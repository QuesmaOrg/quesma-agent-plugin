#!/usr/bin/env node
// The plugin's MCP server: Quesma's connector as four tools. stdio, newline-delimited
// JSON-RPC, no dependencies. The token is read from the credential store on every call and sent in
// the Authorization header; it is never an argument, never in a result, never in the model's context.

import { createInterface } from "node:readline";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expiryOf, load, mask } from "./credentials.mjs";
import { DEFAULT_ORIGIN, signOut, startLogin } from "./login.mjs";
import { CACHE_DIR } from "./paths.mjs";

let pending = null;

const { version: VERSION } = JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8"));
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const RESULTS = join(CACHE_DIR, "results");
const KEEP_RESULTS_MS = 24 * 3600e3;

const GRAPH_TYPES = ["table", "stat", "line", "bar", "stacked_bar", "time_stacked_bar"];

const queryArgs = (required) => ({
  type: "object",
  properties: {
    sql: { type: "string", description: "One SELECT." },
    title: { type: "string", description: "The question the rows answer, as a person would ask it: \"Spend per repository, last 30 days\"." },
    graph_type: {
      type: "string",
      enum: GRAPH_TYPES,
      description: "How the rows are drawn. stat: one row of numbers. bar: (category, value) biggest first. stacked_bar: (category, series, value). line: (time, value) or (time, series, value). time_stacked_bar: (time, series, value). table: anything else.",
    },
  },
  required,
});

const tools = [
  {
    name: "status",
    title: "Connection status",
    annotations: { readOnlyHint: true, openWorldHint: false },
    description: "Whether a Quesma connector token is stored, for which dashboard, and roughly when it expires. Call first; if not connected, tell the user to run /quesma:login.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "login_start",
    title: "Start signing in",
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    description: "Start signing in to Quesma: opens the dashboard in the browser and returns the sign-in link (browser_opened says whether a browser started), which the user can open or copy into another browser. Then call login_wait. Only when the user asks to sign in (/quesma:login).",
    inputSchema: { type: "object", properties: { origin: { type: "string", description: `The dashboard, when it is not ${DEFAULT_ORIGIN} (set by QUESMA_ORIGIN in the plugin's .mcp.json).` } } },
  },
  {
    name: "login_wait",
    title: "Finish signing in",
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    description: "Finish signing in started by login_start: waits until the dashboard hands the token to this machine, up to 3 minutes from the start, stores it, never returns it.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "logout",
    title: "Sign out",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    description: "Sign out of Quesma: end the stored connector token on its dashboard and forget it on this machine. Only when the user asks to sign out (/quesma:logout).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "briefing",
    title: "Organization briefing",
    annotations: { readOnlyHint: true, openWorldHint: true },
    description: "The organization's briefing: which tables each endpoint has, their columns, and the rules. Read it once per session before writing SQL.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "lake_query",
    title: "Query the transcripts lake",
    annotations: { destructiveHint: false, openWorldHint: true },
    description: "One SELECT on the transcripts lake (DuckDB, one row per transcript line). Filter and count on what people typed or what agents did; the judge refuses any statement that returns the text itself.",
    inputSchema: queryArgs(["sql"]),
  },
  {
    name: "metrics_query",
    title: "Query the dashboard metrics",
    annotations: { destructiveHint: false, openWorldHint: true },
    description: "One SELECT on the metrics behind the dashboard's charts (Postgres dialect): sessions, spend, tokens, people, as of the last pour. title and graph_type are required; the dashboard refuses a query without them.",
    inputSchema: queryArgs(["sql", "title", "graph_type"]),
  },
];

function connected() {
  const c = load();
  if (!c) throw new Error("Not connected. Ask the user to run /quesma:login.");
  return c;
}

async function call(path, init = {}) {
  const c = connected();
  const r = await fetch(new URL(path, c.origin), {
    ...init,
    headers: { ...(init.headers || {}), authorization: `Bearer ${c.token}`, ...(init.body ? { "content-type": "application/json" } : {}) },
  });
  // The briefing prints the caller's own token in its curl examples. Masked here, or the token
  // reaches the model's context through the very tool built to keep it out.
  const body = mask(await r.text(), c.token);
  if (r.status === 401) throw new Error(`The token was refused (${body}). It has expired, was signed out, or its issuer lost access. Ask the user to run /quesma:login again.`);
  if (!r.ok) throw new Error(`${r.status}: ${body}`);
  return body;
}

const handlers = {
  async status() {
    const c = load();
    if (!c) return "Not connected. Run /quesma:login.";
    const expires = expiryOf(c);
    return JSON.stringify({ connected: true, origin: c.origin, saved_at: c.saved_at, expires_by: expires.toISOString(), expired: expires < new Date() });
  },
  async login_start({ origin }) {
    const started = await startLogin({ origin: origin || DEFAULT_ORIGIN });
    pending = started.finished;
    return JSON.stringify({ url: started.url, browser_opened: started.opened, waits_until: started.expiresAt });
  },
  async login_wait() {
    if (!pending) throw new Error("No sign-in is in progress. Call login_start first.");
    try {
      const result = await pending;
      return JSON.stringify({ connected: true, ...result });
    } finally {
      pending = null;
    }
  },
  async logout() {
    // The dashboard first: once forgotten here, nothing could end the token there.
    const out = await signOut();
    if (!out) return "Already signed out: no token is stored on this machine.";
    const ended = { origin: out.origin, revoked_on_dashboard: out.revoked, ...(out.revoked ? {} : { still_valid_until: out.still_valid_until }) };
    // Not signed out: a newer sign-in's token is stored, and was not ended.
    if (out.replaced) return JSON.stringify({ signed_out: false, ...ended, note: "Another sign-in stored a new token while this one was being ended. This machine is still signed in with the new one: run logout again to end it too." });
    if (load()) throw new Error("The token is still stored: the keychain refused the delete.");
    return JSON.stringify({ signed_out: true, ...ended });
  },
  briefing: async () =>
    "Plugin note: do not run the curl examples below. Use the lake_query and metrics_query tools of this server; they send the token. Its \"do this first\" turn (one orienting query, then stop and ask) is for a session that starts without a question: when the user already asked one, skip it and answer the question.\n\n" +
    await call("/connector/agent.md"),
  lake_query: async ({ sql, title, graph_type }) =>
    saved(await call("/connector/lake", { method: "POST", body: JSON.stringify({ sql }) }), { endpoint: "lake", sql, title, graph_type }),
  metrics_query: async ({ sql, title, graph_type }) =>
    saved(await call("/connector/dashboard", { method: "POST", body: JSON.stringify({ sql, title, graph_type }) }), { endpoint: "metrics", sql, title, graph_type }),
};

// Every answer is also written to a file, so scripts/chart.mjs can draw it without the model
// copying the rows a second time. Owner-only: the rows are the organization's data.
function saved(body, meta) {
  let result;
  try { result = JSON.parse(body); } catch { return body; }
  mkdirSync(RESULTS, { recursive: true, mode: 0o700 });
  prune();
  const slug = (meta.title ?? "query").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/^-|-$/g, "");
  const file = join(RESULTS, `${new Date().toISOString().replace(/[:.]/g, "-")}-${slug}.json`);
  writeFileSync(file, JSON.stringify({ ...meta, ...result, title: meta.title ?? result.title, graph_type: meta.graph_type ?? result.graph_type }), { mode: 0o600 });
  return `${body}\n\nSaved for charting: ${file}`;
}

function prune() {
  const cutoff = Date.now() - KEEP_RESULTS_MS;
  for (const name of readdirSync(RESULTS)) {
    const file = join(RESULTS, name);
    try {
      if (statSync(file).mtimeMs < cutoff) rmSync(file, { force: true });
    } catch {}
  }
}

function reply(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}

function fail(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");
}

createInterface({ input: process.stdin }).on("line", async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return fail(null, -32700, "parse error"); }
  const { id, method, params } = msg;
  if (id === undefined) return;
  switch (method) {
    case "initialize":
      return reply(id, {
        protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "quesma", version: VERSION },
      });
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, { tools });
    case "tools/call": {
      const handler = handlers[params?.name];
      if (!handler) return fail(id, -32602, `no tool ${params?.name}`);
      try {
        const text = await handler(params.arguments ?? {});
        return reply(id, { content: [{ type: "text", text }] });
      } catch (e) {
        return reply(id, { content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true });
      }
    }
    default:
      return fail(id, -32601, `method not found: ${method}`);
  }
});
