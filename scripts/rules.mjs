#!/usr/bin/env node
// Splits instruction files into rules, one per bullet, numbered item or paragraph, each with the
// file, line and the heading it sits under. Follows `@path` imports the way CLAUDE.md does, so a
// rule reached twice is reported where it is defined.
//
//   node scripts/rules.mjs AGENTS.md web/AGENTS.md web/DESIGN.md
//   node scripts/rules.mjs --discover .     every CLAUDE.md, AGENTS.md, DESIGN.md and SKILL.md
//
// Output: JSON lines {id, file, line, section, kind, text}.

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve, basename } from "node:path";

const NAMES = new Set(["CLAUDE.md", "AGENTS.md", "DESIGN.md", "SKILL.md", "CLAUDE.local.md"]);
const SKIP = new Set(["node_modules", ".git", "repos", ".pnpm-store", "dist", "build", "worktrees"]);

function discover(dir, out = []) {
  let names;
  try { names = readdirSync(dir); } catch { return out; }
  for (const name of names) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    let s;
    try { s = statSync(p); } catch { continue; }
    if (s.isDirectory()) discover(p, out);
    else if (NAMES.has(name)) out.push(p);
  }
  return out;
}

const args = process.argv.slice(2);
const root = resolve(args[0] === "--discover" ? args[1] ?? "." : ".");
const files = args[0] === "--discover" ? discover(root) : args.map((a) => resolve(a));
const seen = new Set();

function emit(file) {
  if (seen.has(file) || !existsSync(file)) return;
  seen.add(file);
  const rel = relative(root, file) || basename(file);
  const lines = readFileSync(file, "utf8").split("\n");
  let section = "";
  let fence = false;
  let para = null;
  const flush = () => {
    if (para) console.log(JSON.stringify(para));
    para = null;
  };
  lines.forEach((raw, i) => {
    const line = raw.trimEnd();
    if (/^\s*```/.test(line)) { fence = !fence; flush(); return; }
    if (fence) return;
    if (i === 0 && line === "---") { fence = true; return; }
    const imp = line.match(/^@(\S+)$/);
    if (imp) { flush(); emit(resolve(dirname(file), imp[1])); return; }
    const h = line.match(/^(#{1,6})\s+(.*)/);
    if (h) { flush(); section = h[2]; return; }
    if (!line.trim() || /^\|?\s*-{3,}/.test(line)) { flush(); return; }
    const item = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)/);
    if (item) {
      flush();
      para = { id: `${rel}:${i + 1}`, file: rel, line: i + 1, section, kind: item[1].length ? "sub-item" : "item", text: item[3] };
      return;
    }
    if (line.startsWith("|")) {
      flush();
      console.log(JSON.stringify({ id: `${rel}:${i + 1}`, file: rel, line: i + 1, section, kind: "table-row", text: line }));
      return;
    }
    if (para) para.text += " " + line.trim();
    else para = { id: `${rel}:${i + 1}`, file: rel, line: i + 1, section, kind: "paragraph", text: line.trim() };
  });
  flush();
}

files.forEach(emit);
