#!/usr/bin/env node
// What repeats across sessions, from the digest sessions.mjs writes: the raw material for
// automation-audit. It counts; it does not judge. A pattern here is a candidate, not a finding.
//
//   node scripts/repeats.mjs <sessions.jsonl> [--min 3]
//   node scripts/repeats.mjs <sessions.jsonl> --prompts    one line per request: session, day, text
//
// Requests are grouped here by shared words only; "address the review on #197" and "new comments on
// #222" share none. --prompts is the list to group by intent.
//
// A command becomes steps: split on && ; || |, env assignments and flags dropped, then the program
// and up to two subcommands ("git push", "make check", "node report.mjs"). Read-only steps (ls,
// grep, git status, ...) are left out: they are how an agent looks, not work to automate.
//
// {
//   "sessions": 36, "from": "2026-09-22", "to": "2026-10-22",
//   "steps":     [{ "step": "gh pr create", "runs": 9, "sessions": 7, "days": 6, "failed": 2, "retried": 1, "ids": [...] }],
//   "sequences": [{ "steps": ["pnpm build", "node shots.mjs", "git push"], "sessions": 4, "days": 4, "ids": [...] }],
//   "chains":    [{ "chain": "pwd · git branch · git status · gh pr view", "runs": 40, "sessions": 9, "days": 8, "ids": [...] }],
//   "prompts":   [{ "example": "prepare screenshots for the PR", "sessions": 5, "days": 5, "ids": [...] }]
// }
//
// steps: a step seen in at least --min sessions. failed: runs whose result was an error. retried:
// sessions where it failed and ran again. sequences: two to five steps in the same order in at least
// --min sessions, the longest form kept. chains: one command line whose steps, read-only ones
// included, recur whole: a check an agent writes out by hand again and again. prompts: requests the person typed in at least --min
// sessions with mostly the same words. ids: the first 8 characters of each session id.

import { readFileSync } from "node:fs";
import { basename } from "node:path";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const min = Number(opt("--min", "3"));
if (!file) {
  console.error("usage: node scripts/repeats.mjs <sessions.jsonl> [--min 3]");
  process.exit(1);
}

const LOOK = new Set(["ls", "cat", "head", "tail", "grep", "rg", "sed", "awk", "find", "wc", "echo", "printf", "cd", "pwd",
  "jq", "sort", "uniq", "cut", "tr", "which", "file", "stat", "diff", "true", "false", "sleep", "date", "test", "[", "xargs",
  "tee", "less", "env", "type", "command", "basename", "dirname", "realpath", "readlink", "du", "df", "ps", "open"]);
const GIT_LOOK = new Set(["status", "diff", "log", "show", "rev-parse", "ls-files", "grep", "blame", "branch", "remote", "config"]);
const TAKES_VALUE = new Set(["-C", "-c", "--prefix", "--dir", "--cwd", "-f", "--file", "-m", "-p", "--project"]);
const RUNNERS = new Set(["node", "python", "python3", "bash", "sh", "zsh", "tsx", "deno", "bun", "uv", "go"]);
const WORD = /^[a-z][a-z0-9:_.-]*$/;

const LEAD = new Set(["sudo", "time", "exec", "!", "do", "then", "else", "if", "while", "until"]);
const SKIP = new Set(["for", "case", "done", "fi", "esac", "{", "}", "(", ")", "function", "return", "local", "set"]);

// "cd x && FOO=1 pnpm -C dashboard run bench | tail" -> ["pnpm run bench"]. Heredoc bodies and
// quoted strings go first: an inline script is one step of its runner, not steps of its own. The
// digest cuts a command at 300 characters, so an unclosed heredoc or quote runs to the end.
function steps(command, look = false) {
  const out = [];
  const bare = command
    .replace(/<<-?\s*['"]?(\w+)['"]?([\s\S]*?\n\s*\1\b|[\s\S]*$)/g, "")
    .replace(/'[^']*'|"(?:[^"\\]|\\.)*"|\$\([^)]*\)/g, "Q")
    .replace(/['"][\s\S]*$/, "");
  for (const part of bare.split(/&&|\|\||;|\||\n/)) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    while (tokens.length && (/^[A-Z_][A-Z0-9_]*=/.test(tokens[0]) || LEAD.has(tokens[0]))) tokens.shift();
    if (!tokens.length || SKIP.has(tokens[0]) || !/^[\w./~-]+$/.test(tokens[0])) continue;
    const prog = basename(tokens[0]);
    if (LOOK.has(prog) && !(look && ["pwd", "ls", "ps", "lsof", "df", "du"].includes(prog))) continue;
    const words = [prog];
    for (let i = 1; i < tokens.length && words.length < 3; i++) {
      const t = tokens[i];
      if (t.startsWith("-")) { if (TAKES_VALUE.has(t)) i++; continue; }
      if (RUNNERS.has(prog) && /\.(m?js|ts|py|sh)$/.test(t)) { words.push(basename(t)); break; }
      if (!WORD.test(t)) break;
      words.push(t);
    }
    if (prog === "git" && GIT_LOOK.has(words[1]) && !look) continue;
    if (out.at(-1) !== words.join(" ")) out.push(words.join(" "));
  }
  return out;
}

const STOP = new Set("the and for you that this with from have can are was but not all its into then them what when how why our your just also please lets let use make sure need want should could would will there here now again some any one".split(" "));
// A link counts as its kind, so two different PR links read as the same word.
const wordsOf = (text) => new Set((text.toLowerCase()
  .replace(/https?:\/\/github\.com\/\S+\/pull\/\S*/g, " pullrequest ")
  .replace(/https?:\/\/\S+/g, " link ")
  .replace(/\[image #\d+\]/g, " ")
  .match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)));
const jaccard = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n / (a.size + b.size - n || 1); };

const sessions = new Map();
for (const line of readFileSync(file, "utf8").split("\n")) {
  if (!line) continue;
  const e = JSON.parse(line);
  if (e.kind === "summary" || !e.session) continue;
  if (!sessions.has(e.session)) sessions.set(e.session, []);
  sessions.get(e.session).push(e);
}

const short = (id) => id.slice(0, 8);
const day = (t) => (t ?? "").slice(0, 10);
const stepStats = new Map();
const seqStats = new Map();
const chainStats = new Map();
const prompts = [];
let from = null, to = null;

for (const [id, events] of sessions) {
  const seq = [];
  let pending = [];
  const failedHere = new Set();
  for (const e of events) {
    const d = day(e.t);
    if (d) { from = !from || d < from ? d : from; to = !to || d > to ? d : to; }
    if (e.kind === "error") {
      for (const s of pending) { stepStats.get(s).failed++; failedHere.add(s); }
      pending = [];
      continue;
    }
    if ((e.kind === "user" || e.kind === "correction") && !e.text.startsWith("[Request interrupted")) {
      const w = wordsOf(e.text);
      if (w.size >= 3) prompts.push({ id, d, text: e.text, w });
      continue;
    }
    if (e.kind !== "bash" && e.kind !== "skill") continue;
    pending = [];
    const chain = e.kind === "bash" ? steps(e.text, true) : [];
    if (chain.length >= 2) {
      const key = chain.join(" · ");
      if (!chainStats.has(key)) chainStats.set(key, { chain: key, runs: 0, sessions: new Set(), days: new Set() });
      const st = chainStats.get(key);
      st.runs++; st.sessions.add(id); st.days.add(d);
    }
    for (const s of e.kind === "skill" ? [`skill ${e.text}`] : steps(e.text)) {
      if (!stepStats.has(s)) stepStats.set(s, { step: s, runs: 0, sessions: new Set(), days: new Set(), failed: 0, retried: new Set() });
      const st = stepStats.get(s);
      if (failedHere.has(s)) st.retried.add(id);
      st.runs++; st.sessions.add(id); st.days.add(d);
      pending.push(s);
      if (seq.at(-1) !== s) seq.push(s);
    }
  }
  const grams = new Set();
  for (let n = 2; n <= 5; n++) for (let i = 0; i + n <= seq.length; i++) {
    const g = seq.slice(i, i + n);
    if (new Set(g).size === n) grams.add(JSON.stringify(g));
  }
  for (const g of grams) {
    if (!seqStats.has(g)) seqStats.set(g, { steps: JSON.parse(g), sessions: new Set(), days: new Set() });
    const st = seqStats.get(g);
    st.sessions.add(id);
    st.days.add(day(events[0]?.t));
  }
}

const finish = (o) => ({ ...o, sessions: o.sessions.size, days: o.days.size, ids: [...o.sessions].map(short) });

const stepsOut = [...stepStats.values()].filter((s) => s.sessions.size >= min)
  .map((s) => finish({ ...s, retried: s.retried.size }))
  .sort((a, b) => b.sessions - a.sessions || b.runs - a.runs);

// Keep a sequence only if no longer one holds it in as many sessions.
const contains = (big, small) => big.join("\u0000").includes(small.join("\u0000"));
const seqs = [...seqStats.values()].filter((s) => s.sessions.size >= min).sort((a, b) => b.steps.length - a.steps.length);
const seqOut = seqs.filter((s) => !seqs.some((o) => o.steps.length > s.steps.length && o.sessions.size >= s.sessions.size && contains(o.steps, s.steps)))
  .map(finish)
  .sort((a, b) => b.sessions * b.steps.length - a.sessions * a.steps.length)
  .slice(0, 25);

const clusters = [];
for (const p of prompts) {
  const c = clusters.find((c) => jaccard(c.w, p.w) >= 0.4);
  if (c) c.members.push(p); else clusters.push({ w: p.w, members: [p] });
}
const promptsOut = clusters
  .map((c) => ({ c, sessions: new Set(c.members.map((m) => m.id)), days: new Set(c.members.map((m) => m.d)) }))
  .filter((x) => x.sessions.size >= min)
  .map(({ c, sessions, days }) => ({
    example: c.members.map((m) => m.text).sort((a, b) => a.length - b.length)[0].replace(/\s+/g, " ").slice(0, 160),
    sessions: sessions.size, days: days.size, ids: [...sessions].map(short),
  }))
  .sort((a, b) => b.sessions - a.sessions)
  .slice(0, 25);

if (args.includes("--prompts")) {
  const seen = new Set();
  for (const p of prompts) {
    const text = p.text.replace(/\s+/g, " ").slice(0, 100);
    if (seen.has(text)) continue;
    seen.add(text);
    process.stdout.write(`${short(p.id)} ${p.d} ${text}\n`);
  }
  process.exit(0);
}

const chainsOut = [...chainStats.values()].filter((c) => c.sessions.size >= min)
  .map(finish)
  .sort((a, b) => b.sessions - a.sessions || b.runs - a.runs)
  .slice(0, 25);

process.stdout.write(JSON.stringify({ sessions: sessions.size, from, to, steps: stepsOut.slice(0, 40), sequences: seqOut, chains: chainsOut, prompts: promptsOut }, null, 1) + "\n");
