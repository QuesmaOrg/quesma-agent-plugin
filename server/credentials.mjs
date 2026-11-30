// Where the connector token lives between sessions. Never in a prompt, a transcript, an env file or
// the plugin directory: the model calls tools, the tools read the token, the token never reaches the
// context. macOS keychain first; elsewhere a 0600 file under the user's config directory.

import { execFileSync } from "node:child_process";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR } from "./paths.mjs";

// The keychain entry keeps its first name, so a token stored by an earlier version is still found.
const SERVICE = "quesma-agent-statement";
const ACCOUNT = "connector";
const FILE = join(CONFIG_DIR, "credentials.json");
const LOCK = join(CONFIG_DIR, "credentials.lock");

const onMac = process.platform === "darwin";
/** Whether the token is kept in an OS keychain. Elsewhere it is a file any process of the user can read. */
export const IN_KEYCHAIN = onMac;

/** A dashboard from before it told the plugin a token's expiry mints one that lives this long. */
const UNSTATED_HOURS = 12;

/** When the stored token stops working, as the dashboard said at sign-in. */
export const expiryOf = (c) => new Date(c.expires_at ?? Date.parse(c.saved_at) + UNSTATED_HOURS * 3600e3);

/** @returns {{origin: string, token: string, saved_at: string, expires_at?: string} | null} */
export function load() {
  try {
    const raw = onMac
      ? execFileSync("security", ["find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()
      : existsSync(FILE) ? readFileSync(FILE, "utf8") : "";
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function save(origin, token, expiresAt) {
  const value = JSON.stringify({ origin, token, saved_at: new Date().toISOString(), ...(expiresAt ? { expires_at: expiresAt } : {}) });
  if (onMac) {
    // -U updates an existing item. The secret goes in argv for the moment `security` runs; the
    // keychain offers no stdin form for -w that is not interactive.
    execFileSync("security", ["add-generic-password", "-U", "-s", SERVICE, "-a", ACCOUNT, "-w", value], { stdio: "ignore" });
    return "macOS keychain";
  }
  mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(FILE, value, { mode: 0o600 });
  chmodSync(FILE, 0o600);
  return FILE;
}

export const mask = (text, token) =>
  text.replaceAll(token, "<token: kept by the quesma plugin>").replace(/qst_[A-Za-z0-9_-]{20,}/g, "<token>");

export function forget() {
  if (onMac) {
    try { execFileSync("security", ["delete-generic-password", "-s", SERVICE, "-a", ACCOUNT], { stdio: "ignore" }); } catch {}
  } else {
    rmSync(FILE, { force: true });
  }
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Runs `fn` while holding the lock every process of this plugin shares for the stored credential.
 * Reading it and then saving or deleting it is two steps, and another Claude Code or Codex signing
 * in between them would have its token overwritten or deleted without anyone ending it. The lock is
 * a file created exclusively and removed afterwards; one left behind by a process that died is
 * taken over after `staleMs`. `fn` is short and does no network: the dashboard is asked outside.
 */
export async function locked(fn, { path = LOCK, waitMs = 10_000, staleMs = 30_000 } = {}) {
  mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 });
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      closeSync(openSync(path, "wx", 0o600));
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let age = 0;
      try { age = Date.now() - statSync(path).mtimeMs; } catch { continue; }
      if (age > staleMs) { rmSync(path, { force: true }); continue; }
      if (Date.now() > deadline) throw new Error("The stored credential is locked by another quesma process. Try again.");
      await pause(20 + Math.random() * 30);
    }
  }
  try {
    return await fn();
  } finally {
    rmSync(path, { force: true });
  }
}
