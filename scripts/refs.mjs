#!/usr/bin/env node
// Finds what instruction files point at and checks it still exists: file paths, make targets,
// package scripts, and markdown links. A rule that names something gone is a stale rule.
//
//   node scripts/refs.mjs [--root .] AGENTS.md web/AGENTS.md
//
// Output: JSON lines {file, line, kind, ref, exists} for every reference; --missing prints only the
// ones that do not resolve.

import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve, relative } from "node:path";

const args = process.argv.slice(2);
const missingOnly = args.includes("--missing");
const rootAt = args.indexOf("--root");
const root = resolve(rootAt >= 0 ? args[rootAt + 1] : ".");
const files = args.filter((a, i) => !a.startsWith("--") && (rootAt < 0 || i !== rootAt + 1));

function makeTargets(dir) {
  const mk = join(dir, "Makefile");
  if (!existsSync(mk)) return null;
  return new Set([...readFileSync(mk, "utf8").matchAll(/^([A-Za-z0-9_.-]+)\s*:(?!=)/gm)].map((m) => m[1]));
}

function pkgScripts(dir) {
  const p = join(dir, "package.json");
  if (!existsSync(p)) return null;
  try { return new Set(Object.keys(JSON.parse(readFileSync(p, "utf8")).scripts ?? {})); } catch { return null; }
}

// A bare file name (`styles.css`) resolves if the repository tracks one by that name anywhere.
let tracked = [];
try { tracked = execFileSync("git", ["-C", root, "ls-files"], { stdio: ["ignore", "pipe", "ignore"] }).toString().split("\n"); } catch {}
const inRepo = (ref) => tracked.some((t) => t === ref || t.endsWith("/" + ref) || t.startsWith(ref.replace(/\/$/, "") + "/"));

const looksLikePath = (s) => /^[\w.@~-]*\/[\w./@*-]*$|^[\w-]+\.(md|ts|tsx|js|mjs|go|py|sql|json|ya?ml|toml|sh|css)$/.test(s) && !/^https?:/.test(s);

for (const f of files) {
  const file = resolve(f);
  const here = dirname(file);
  readFileSync(file, "utf8").split("\n").forEach((line, i) => {
    const out = (kind, ref, exists) => {
      if (!missingOnly || !exists) console.log(JSON.stringify({ file: relative(root, file), line: i + 1, kind, ref, exists }));
    };
    for (const [, target] of line.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (/^https?:|^mailto:/.test(target)) continue;
      out("link", target, existsSync(resolve(here, target)));
    }
    for (const [, code] of line.matchAll(/`([^`]+)`/g)) {
      const make = code.match(/^make(?:\s+-C\s+(\S+))?\s+(\w[\w.-]*)/);
      if (make) {
        const dir = resolve(root, make[1] ?? ".");
        const t = makeTargets(dir);
        if (t) out("make-target", code, t.has(make[2]));
        continue;
      }
      const pnpm = code.match(/^(?:pnpm|npm run|yarn)(?:\s+-C\s+(\S+))?\s+(?:run\s+)?([\w:.-]+)/);
      if (pnpm) {
        const s = pkgScripts(resolve(root, pnpm[1] ?? "."));
        if (s && !["install", "add", "exec", "dlx", "i"].includes(pnpm[2])) out("package-script", code, s.has(pnpm[2]));
        continue;
      }
      const token = code.split(/\s+/)[0].replace(/[:,]$/, "");
      if (looksLikePath(token) && !token.includes("<") && !token.includes("*")) {
        out("path", token, existsSync(resolve(here, token)) || existsSync(resolve(root, token)) || inRepo(token));
      }
    }
  });
}
