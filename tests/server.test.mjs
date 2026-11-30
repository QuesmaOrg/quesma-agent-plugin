import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { test } from "node:test";

import { createServer } from "node:http";

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expiryOf, locked, mask } from "../server/credentials.mjs";
import { connect, dashboardOrigin, parseExpiry, parsePrompt, revoke, signOut, startLogin } from "../server/login.mjs";
import { renderTerm } from "../scripts/chart-term.mjs";

const manifest = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const TOKEN = `qst_${"a".repeat(32)}`;
const IN_30_DAYS = new Date(Date.now() + 30 * 24 * 3600e3).toISOString();

test("the manifests carry one version", () => {
  const { version } = manifest(".claude-plugin/plugin.json");
  assert.equal(manifest(".codex-plugin/plugin.json").version, version);
  assert.deepEqual(manifest(".claude-plugin/marketplace.json").plugins.map((p) => p.version), [version]);
});

test("a connector prompt gives its token and dashboard", () => {
  const text = `Read https://app.example.com/connector/agent.md with curl -H "Authorization: Bearer ${TOKEN}"`;
  assert.deepEqual(parsePrompt(text), { token: TOKEN, origin: "https://app.example.com" });
  assert.equal(parsePrompt("no token here"), null);
});

test("a reply never carries a token", () => {
  const other = `qst_${"b".repeat(24)}`;
  const out = mask(`curl -H "Bearer ${TOKEN}" and ${other}`, TOKEN);
  assert.ok(!out.includes(TOKEN) && !out.includes(other));
});

function server() {
  const child = spawn(process.execPath, [new URL("../server/mcp.mjs", import.meta.url).pathname], { stdio: ["pipe", "pipe", "inherit"] });
  const waiting = new Map();
  createInterface({ input: child.stdout }).on("line", (line) => {
    const msg = JSON.parse(line);
    waiting.get(msg.id)?.(msg);
  });
  let id = 0;
  const ask = (method, params) =>
    new Promise((done) => {
      waiting.set(++id, done);
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  return { ask, stop: () => child.kill() };
}

test("the MCP server agrees on a protocol it knows and reports the manifest version", async () => {
  const s = server();
  try {
    const known = await s.ask("initialize", { protocolVersion: "2025-06-18" });
    assert.equal(known.result.protocolVersion, "2025-06-18");
    assert.equal(known.result.serverInfo.version, manifest(".claude-plugin/plugin.json").version);
    const unknown = await s.ask("initialize", { protocolVersion: "2099-01-01" });
    assert.equal(unknown.result.protocolVersion, "2025-11-25");
    const { result } = await s.ask("tools/list");
    for (const tool of result.tools) assert.ok(tool.title && tool.annotations, tool.name);
    assert.equal((await s.ask("nope")).error.code, -32601);
  } finally {
    s.stop();
  }
});

test("sign-in takes only the post that carries its state", async () => {
  let stored;
  let posted;
  let asked;
  const started = await startLogin({
    origin: "https://app.example.com",
    long: true,
    timeoutMs: 10_000,
    store: async (found) => (stored = found),
    open: (url) => {
      const page = new URL(url);
      asked = page.searchParams.get("long");
      const post = (state) =>
        fetch(`http://127.0.0.1:${page.searchParams.get("port")}/callback`, {
          method: "POST",
          body: new URLSearchParams({ state, prompt: `https://app.example.com/connector/agent.md ${TOKEN}`, expires_at: IN_30_DAYS }),
        }).then((r) => r.status);
      posted = (async () => [await post("forged"), await post(page.searchParams.get("state"))])();
    },
  });
  await started.finished;
  assert.deepEqual(await posted, [400, 200]);
  assert.equal(stored.token, TOKEN);
  assert.equal(stored.expiresAt, IN_30_DAYS);
  assert.equal(asked, "1", "with a keychain, the link asks for the long-lived token");
});

test("without a keychain the link does not ask for the long-lived token", async () => {
  let link;
  const started = await startLogin({ origin: "https://app.example.com", long: false, timeoutMs: 50, store: async () => ({}), open: (url) => { link = new URL(url); } });
  await assert.rejects(started.finished, /No sign-in arrived/);
  assert.equal(link.searchParams.get("long"), null);
  assert.ok(link.searchParams.get("state"));
});

// A dashboard that answers the briefing and the revoke, and remembers which tokens it ended.
async function fakeDashboard() {
  const ended = [];
  const server = createServer((rq, rs) => {
    const token = (rq.headers.authorization ?? "").replace("Bearer ", "");
    if (rq.method === "DELETE" && rq.url === "/connector/token") { ended.push(token); rs.writeHead(200).end("{}"); return; }
    rs.writeHead(200).end("# Coding agent data for acme\n");
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  return { origin: `http://127.0.0.1:${server.address().port}`, ended, close: () => server.close() };
}

// The credential store, in memory: what the keychain or the file holds, one credential at a time.
// Its lock runs the step at once: these tests are one process, and never touch the real lock file.
function memoryStore() {
  let stored = null;
  return {
    lock: async (fn) => fn(),
    loadStored: () => stored,
    saveStored: (origin, token, expiresAt) => { stored = { origin, token, saved_at: new Date().toISOString(), ...(expiresAt ? { expires_at: expiresAt } : {}) }; return "memory"; },
    forgetStored: () => { stored = null; },
    put: (c) => { stored = c; },
  };
}

test("signing in again ends the token it replaces, and signing out ends the one that is left", async () => {
  const dashboard = await fakeDashboard();
  const store = memoryStore();
  const A = `qst_${"a".repeat(32)}`, B = `qst_${"b".repeat(32)}`;
  try {
    await connect({ token: A, origin: dashboard.origin, expiresAt: IN_30_DAYS }, store);
    assert.deepEqual(dashboard.ended, [], "a first sign-in replaces nothing");
    await connect({ token: A, origin: dashboard.origin, expiresAt: IN_30_DAYS }, store);
    assert.deepEqual(dashboard.ended, [], "the same token stored again is not ended");
    await connect({ token: B, origin: dashboard.origin, expiresAt: IN_30_DAYS }, store);
    assert.deepEqual(dashboard.ended, [A], "the replaced token is ended on its dashboard");
    assert.equal(store.loadStored().token, B);
    const out = await signOut(store);
    assert.deepEqual(dashboard.ended, [A, B]);
    assert.deepEqual({ signed_out: out.signed_out, revoked: out.revoked, replaced: out.replaced }, { signed_out: true, revoked: true, replaced: false });
    assert.equal(store.loadStored(), null);
    assert.equal(await signOut(store), null, "nothing stored is nothing to sign out");
  } finally {
    dashboard.close();
  }
});

test("a sign-in that lands while signing out is not erased", async () => {
  const store = memoryStore();
  const A = { origin: "https://app.example.com", token: `qst_${"a".repeat(32)}`, saved_at: new Date().toISOString() };
  const B = { ...A, token: `qst_${"b".repeat(32)}` };
  store.put(A);
  let ended;
  // Another process stores B while the dashboard is being asked to end A.
  const out = await signOut({ ...store, end: async (c) => { ended = c.token; store.put(B); return true; } });
  assert.equal(ended, A.token, "the token that was stored when sign-out began is the one ended");
  assert.equal(out.replaced, true);
  assert.equal(out.signed_out, false, "this machine is still signed in, with the newer token");
  assert.equal(store.loadStored().token, B.token, "the new sign-in's token is kept");
});

test("the check and the delete are one step: a sign-in that lands just before it is seen, not deleted", async () => {
  const store = memoryStore();
  const A = { origin: "https://app.example.com", token: `qst_${"a".repeat(32)}`, saved_at: new Date().toISOString(), expires_at: IN_30_DAYS };
  const B = { ...A, token: `qst_${"b".repeat(32)}` };
  store.put(A);
  // The other process saves B after the dashboard answered and before this one takes the lock:
  // the window the first fix left open. Whatever is stored when the lock is held is what counts.
  const lock = async (fn) => { store.put(B); return fn(); };
  const out = await signOut({ ...store, lock, end: async () => false });
  assert.equal(store.loadStored().token, B.token);
  assert.deepEqual(out, { origin: A.origin, signed_out: false, revoked: false, replaced: true, still_valid_until: IN_30_DAYS }, "and the token that was not ended is named with its date");
});

test("a replaced token the dashboard could not end is reported with the date it stays valid until", async () => {
  const dashboard = await fakeDashboard();
  const store = memoryStore();
  const A = `qst_${"a".repeat(32)}`, B = `qst_${"b".repeat(32)}`;
  try {
    await connect({ token: A, origin: dashboard.origin, expiresAt: IN_30_DAYS }, store);
    const first = await connect({ token: A, origin: dashboard.origin, expiresAt: IN_30_DAYS }, store);
    assert.equal(first.replaced_token, undefined, "nothing was replaced");
    // The old token's dashboard is down when the new sign-in tries to end it.
    const second = await connect({ token: B, origin: dashboard.origin, expiresAt: IN_30_DAYS }, { ...store, end: async () => false });
    assert.deepEqual(second.replaced_token, { origin: dashboard.origin, revoked: false, still_valid_until: IN_30_DAYS });
    assert.equal(store.loadStored().token, B, "the new sign-in still succeeds");
    const third = await connect({ token: A, origin: dashboard.origin, expiresAt: IN_30_DAYS }, store);
    assert.deepEqual(third.replaced_token, { origin: dashboard.origin, revoked: true }, "an ended one is reported as ended, with no date");
  } finally {
    dashboard.close();
  }
});

test("the credential lock holds across processes: no update is lost", async () => {
  const dir = mkdtempSync(join(tmpdir(), "quesma-lock-"));
  const counter = join(dir, "counter"), path = join(dir, "credentials.lock");
  writeFileSync(counter, "0");
  const worker = `
    import { readFileSync, writeFileSync } from "node:fs";
    import { locked } from ${JSON.stringify(new URL("../server/credentials.mjs", import.meta.url).href)};
    for (let i = 0; i < 20; i++) {
      await locked(async () => {
        const n = Number(readFileSync(${JSON.stringify(counter)}, "utf8"));
        await new Promise((r) => setTimeout(r, 1));
        writeFileSync(${JSON.stringify(counter)}, String(n + 1));
      }, { path: ${JSON.stringify(path)} });
    }`;
  try {
    const exits = await Promise.all(Array.from({ length: 4 }, () => new Promise((done) => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", worker], { stdio: ["ignore", "ignore", "inherit"] });
      child.on("exit", done);
    })));
    assert.deepEqual(exits, [0, 0, 0, 0]);
    assert.equal(readFileSync(counter, "utf8"), "80", "four processes, twenty read-modify-write steps each");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a lock left by a process that died is taken over, and a held one is waited for", async () => {
  const dir = mkdtempSync(join(tmpdir(), "quesma-lock-"));
  const path = join(dir, "credentials.lock");
  try {
    writeFileSync(path, "");
    assert.equal(await locked(() => "ran", { path, staleMs: 0 }), "ran", "a stale lock does not block forever");
    writeFileSync(path, "");
    await assert.rejects(locked(() => "ran", { path, waitMs: 60, staleMs: 60_000 }), /locked by another quesma process/);
    rmSync(path);
    const order = [];
    await Promise.all([
      locked(async () => { order.push("a in"); await new Promise((r) => setTimeout(r, 40)); order.push("a out"); }, { path }),
      locked(async () => { order.push("b in"); order.push("b out"); }, { path }),
    ]);
    assert.deepEqual(order, ["a in", "a out", "b in", "b out"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a token the dashboard could not end is forgotten here, with the date it stays valid until", async () => {
  const store = memoryStore();
  store.put({ origin: "https://app.example.com", token: TOKEN, saved_at: new Date().toISOString(), expires_at: IN_30_DAYS });
  const out = await signOut({ ...store, end: async () => false });
  assert.deepEqual(out, { origin: "https://app.example.com", signed_out: true, revoked: false, replaced: false, still_valid_until: IN_30_DAYS });
  assert.equal(store.loadStored(), null);
});

test("the expiry is the dashboard's when it states one in the future, and 12 hours when it states none", () => {
  assert.equal(parseExpiry(IN_30_DAYS), IN_30_DAYS);
  for (const none of [null, "", "soon", "2020-01-01T00:00:00.000Z"]) assert.equal(parseExpiry(none), null, String(none));
  assert.equal(expiryOf({ saved_at: "2026-11-13T10:00:00.000Z", expires_at: IN_30_DAYS }).toISOString(), IN_30_DAYS);
  assert.equal(expiryOf({ saved_at: "2026-11-13T10:00:00.000Z" }).toISOString(), "2026-11-13T22:00:00.000Z");
});

test("signing out ends the token on the dashboard, and says so only when the dashboard took it", async () => {
  const seen = [];
  let answer = 200;
  const dashboard = createServer((rq, rs) => {
    seen.push(`${rq.method} ${rq.url} ${rq.headers.authorization}`);
    rs.writeHead(answer).end("{}");
  });
  await new Promise((ready) => dashboard.listen(0, "127.0.0.1", ready));
  const origin = `http://127.0.0.1:${dashboard.address().port}`;
  try {
    assert.equal(await revoke({ token: TOKEN, origin }), true);
    assert.deepEqual(seen, [`DELETE /connector/token Bearer ${TOKEN}`]);
    answer = 401;
    assert.equal(await revoke({ token: TOKEN, origin }), true, "a token the dashboard no longer knows is ended already");
    answer = 404;
    assert.equal(await revoke({ token: TOKEN, origin }), false, "a dashboard from before the route cannot end it");
  } finally {
    dashboard.close();
  }
  assert.equal(await revoke({ token: TOKEN, origin }), false, "a dashboard that cannot be reached cannot end it");
});

test("every chart type draws, and an unknown one draws as a table", () => {
  const data = { title: "Spend", endpoint: "metrics", columns: ["day", "model", "cost_usd"], rows: [["2026-11-01", "claude", 10], ["2026-11-02", "gpt-5", 4]] };
  for (const graph of ["table", "stat", "line", "bar", "stacked_bar", "time_stacked_bar"]) {
    assert.match(renderTerm(data, graph, 80), /Spend/, graph);
  }
  assert.equal(renderTerm(data, "sankey", 80), renderTerm(data, "table", 80));
});

test("a token goes only to https, or to plain http on this machine", async () => {
  assert.equal(dashboardOrigin("https://eu.app.quesma.com/ask"), "https://eu.app.quesma.com");
  assert.equal(dashboardOrigin("http://localhost:5173"), "http://localhost:5173");
  assert.equal(dashboardOrigin("http://127.0.0.1:8080"), "http://127.0.0.1:8080");
  assert.equal(dashboardOrigin("http://[::1]:8080"), "http://[::1]:8080");
  for (const bad of ["http://app.example.com", "http://192.168.1.5:8080", "ftp://app.example.com", "app.example.com"]) {
    assert.throws(() => dashboardOrigin(bad), /is not a dashboard address/, bad);
  }
  await assert.rejects(startLogin({ origin: "http://app.example.com", open: async () => true }), /http:\/\/ only for localhost/);
});
