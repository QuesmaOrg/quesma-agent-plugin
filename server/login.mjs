// Signing in: find a connector prompt, check its token against the dashboard, store it. Shared by
// the MCP `login_start` and `login_wait` tools and bin/quesma-login.mjs. Nothing here returns or prints the token.

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { IN_KEYCHAIN, expiryOf, forget, load, locked, save } from "./credentials.mjs";

const onMac = process.platform === "darwin";

const OPEN = onMac ? ["open", []] : process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler"]] : ["xdg-open", []];

export const DEFAULT_ORIGIN = (process.env.QUESMA_ORIGIN || "https://app.quesma.com").replace(/\/+$/, "");
/** Set by codex/mcp.json, so the Ask page counts and names a Codex login as Codex; Claude Code sets none. */
export const AGENT = process.env.QUESMA_AGENT === "codex" ? "codex" : null;

/** The token and dashboard origin in the connector prompt the dashboard posts, or null. */
export function parsePrompt(text) {
  const token = text.match(/qst_[A-Za-z0-9_-]{20,}/)?.[0];
  const origin = text.match(/(https?:\/\/[^\s'"]+?)\/connector\//)?.[1];
  return token && origin ? { token, origin } : null;
}

/** Resolves whether a browser could be started; false where there is none to start, as over SSH. */
export function openBrowser(url) {
  return new Promise((resolve) => {
    const child = spawn(OPEN[0], [...OPEN[1], url], { stdio: "ignore", detached: true });
    child.once("error", () => resolve(false));
    child.once("spawn", () => {
      child.unref();
      resolve(true);
    });
  });
}

const THIS_MACHINE = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The dashboard a token may go to: https, or plain http only on this machine, a local dashboard.
 *  Anywhere else plain http would send the token, and every query after it, over the network
 *  unencrypted. Returns the origin; throws for anything else. */
export function dashboardOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${value} is not a dashboard address.`);
  }
  if (url.protocol === "https:" || (url.protocol === "http:" && THIS_MACHINE.has(url.hostname))) return url.origin;
  throw new Error(`${url.origin} is not a dashboard address: use https://, or http:// only for localhost or 127.0.0.1.`);
}

/** The expiry the dashboard posts beside the prompt, as an ISO time, or null when it posts none or nonsense. */
export function parseExpiry(text) {
  const at = Date.parse(text ?? "");
  return Number.isFinite(at) && at > Date.now() ? new Date(at).toISOString() : null;
}

/**
 * Checks the token against the briefing and stores it. Returns what can be shown. The origin is the
 * one the dashboard posted, so it is checked again here, where the token is sent and stored.
 *
 * The token it replaces is ended on its dashboard: once overwritten, nothing here holds it to end
 * it later. Reading the old one and saving the new one happen under the credential lock, as one
 * step. When the dashboard could not be told, the result says so, with the date the old token
 * stays valid until: it is the last moment anything here knows that token existed.
 */
export async function connect({ token, origin, expiresAt }, { loadStored = load, saveStored = save, end = revoke, lock = locked } = {}) {
  const base = dashboardOrigin(origin);
  const r = await fetch(new URL("/connector/agent.md", base), { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`${base} refused the token: ${r.status}`);
  const title = (await r.text()).split("\n").find((l) => l.startsWith("# ")) ?? "";
  const { replaced, where } = await lock(() => {
    const before = loadStored();
    return { replaced: before && before.token !== token ? before : null, where: saveStored(base, token, expiresAt) };
  });
  const expires = expiryOf({ expires_at: expiresAt ?? undefined, saved_at: new Date().toISOString() });
  const result = { origin: base, briefing: title.replace(/^# /, ""), stored_in: where, expires_by: expires.toISOString() };
  if (!replaced) return result;
  const revoked = await end(replaced);
  return { ...result, replaced_token: { origin: replaced.origin, revoked, ...(revoked ? {} : { still_valid_until: expiryOf(replaced).toISOString() }) } };
}

/**
 * Ends the token on its dashboard: DELETE /connector/token, with the token as the proof. True when
 * the dashboard ended it or no longer has it: that route answers 401 only for a token that is
 * unknown or expired, never for one whose issuer is merely refused, so a 401 is not a token that
 * could work again. False when the dashboard could not be asked or is a build from before the
 * route (404): the token then stays valid there until it expires.
 */
export async function revoke({ token, origin }) {
  try {
    const r = await fetch(new URL("/connector/token", origin), { method: "DELETE", headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
    return r.ok || r.status === 401;
  } catch {
    return false;
  }
}

/**
 * Signs out: ends the stored token on its dashboard, then forgets it here. Null when none is stored.
 *
 * The token is forgotten only if it is still the one that was ended, and that check and the delete
 * are one step under the credential lock: another process may sign in while the dashboard is asked,
 * and its token was not ended and must not be lost. `signed_out` is whether this machine holds no
 * token afterwards; `replaced` is that a newer sign-in's token is still stored.
 */
export async function signOut({ loadStored = load, forgetStored = forget, end = revoke, lock = locked } = {}) {
  const stored = loadStored();
  if (!stored) return null;
  const revoked = await end(stored);
  const replaced = await lock(() => {
    const now = loadStored();
    if (now && now.token !== stored.token) return true;
    forgetStored();
    return false;
  });
  return { origin: stored.origin, signed_out: !replaced, revoked, replaced, still_valid_until: revoked ? null : expiryOf(stored).toISOString() };
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms).unref());

const DONE_PAGE = (ok, text) => `<!doctype html><meta charset="utf-8"><title>Quesma</title>
<body style="background:#080808;color:#dedbd5;font:15px system-ui;display:grid;place-items:center;height:100vh;margin:0">
<div><b style="color:${ok ? "#83bd92" : "#ff8f7d"}">${ok ? "Connected" : "Not connected"}</b><p>${text}</p></div>`;

/**
 * The dashboard's Ask page, opened with ?port=&state=, posts the minted prompt here with that state.
 * Bound to 127.0.0.1 on a random port; answers one valid post, refuses everything else.
 */
function loopback(state) {
  let settle;
  const got = new Promise((resolve) => { settle = resolve; });
  const server = createServer((rq, rs) => {
    if (rq.method !== "POST" || rq.url !== "/callback") { rs.writeHead(404).end(); return; }
    let body = "";
    rq.on("data", (c) => { body += c; if (body.length > 64_000) rq.destroy(); });
    rq.on("end", () => {
      const form = new URLSearchParams(body);
      const prompt = form.get("state") === state ? parsePrompt(form.get("prompt") ?? "") : null;
      const found = prompt && { ...prompt, expiresAt: parseExpiry(form.get("expires_at")) };
      if (!found) {
        rs.writeHead(400, { "content-type": "text/html; charset=utf-8" }).end(DONE_PAGE(false, "This sign-in was not started by this Claude Code. Run /quesma:login again."));
        return;
      }
      settle({ found, rs });
    });
  });
  const ready = new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
  return { ready, got, close: () => server.close() };
}

/**
 * Opens the dashboard's Ask page with ?port=&state= (and &agent=codex from Codex); the dashboard
 * mints a token for the signed-in user on their click and posts it to a one-time listener on
 * 127.0.0.1. There is no other way in: the page no longer offers a prompt to copy.
 */
export async function startLogin({ origin = DEFAULT_ORIGIN, agent = AGENT, long = IN_KEYCHAIN, timeoutMs = 180_000, open = openBrowser, store = connect } = {}) {
  const base = dashboardOrigin(origin);
  const state = randomBytes(24).toString("base64url");
  const listener = loopback(state);
  const port = await listener.ready;
  const page = new URL("/ask", base);
  page.searchParams.set("port", String(port));
  page.searchParams.set("state", state);
  if (agent) page.searchParams.set("agent", agent);
  // The long-lived token is asked for only where it goes into a keychain. This plugin reads the
  // expiry the dashboard hands over either way; a file any process of the user can read keeps the
  // dashboard's short default.
  if (long) page.searchParams.set("long", "1");
  const url = page.toString();
  const opened = (await open(url)) === true;
  const until = Date.now() + timeoutMs;
  const timeout = sleep(timeoutMs).then(() => null);
  const finished = (async () => {
    try {
      const first = await Promise.race([listener.got, timeout]);
      if (!first) throw new Error(`No sign-in arrived in ${Math.round(timeoutMs / 1000)} seconds. Run /quesma:login again.`);
      let result;
      try {
        result = await store(first.found);
      } catch (e) {
        first.rs.writeHead(401, { "content-type": "text/html; charset=utf-8" }).end(DONE_PAGE(false, "The dashboard refused the token. Run /quesma:login again."));
        throw e;
      }
      first.rs.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(DONE_PAGE(true, "Claude Code is connected to Quesma. You can close this tab."));
      return result;
    } finally {
      listener.close();
    }
  })();
  finished.catch(() => {});
  return { url, opened, expiresAt: new Date(until).toISOString(), finished };
}

export async function loginFromBrowser(options = {}) {
  const { finished } = await startLogin(options);
  return finished;
}
