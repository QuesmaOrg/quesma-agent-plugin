#!/usr/bin/env node
// A compact digest of this machine's Claude Code sessions for one project, for checking rules
// against what agents actually did. Reads ~/.claude/projects/<project>/*.jsonl ($CLAUDE_CONFIG_DIR
// when set), which only ever holds this user's own sessions; the team's sessions are read through
// the lake instead, where the text never comes back (scripts/EVIDENCE.md).
//
//   node scripts/sessions.mjs [--project <repo path>] [--days 30] [--out <file>]
//
// One JSON line per event: {session, t, branch, kind, text}. Kinds:
//   user        what the person typed (first 400 characters)
//   correction  a user message that pushes back ("no", "don't", "I said", "why did you", ...)
//   bash        a shell command the agent ran (first 300 characters)
//   edit        a file the agent wrote or edited
//   tool        any other tool call, by name
//   skill       a skill the agent loaded
//   error       a tool call that failed: the first line of its result (first 120 characters)
// Then one {kind: "summary"} line per session with counts.

import { readdirSync, readFileSync, statSync, createWriteStream } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const project = resolve(opt("--project", process.cwd()));
const days = Number(opt("--days", "30"));
const outPath = opt("--out", null);
const out = outPath ? createWriteStream(outPath) : process.stdout;

const dir = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects", project.replace(/[^A-Za-z0-9]/g, "-"));
const since = Date.now() - days * 86400e3;
const CORRECTION = /^(no\b|nope|don'?t|do not|stop|wrong|why did you|why are you|i said|i told you|not what i|you (forgot|missed|ignored|didn'?t)|again\b|revert|undo)/i;

const emit = (o) => out.write(JSON.stringify(o) + "\n");
const textOf = (content) => typeof content === "string" ? content
  : Array.isArray(content) ? content.filter((c) => c.type === "text").map((c) => c.text).join("\n") : "";

let files;
try {
  files = readdirSync(dir).filter((f) => f.endsWith(".jsonl")).map((f) => join(dir, f)).filter((f) => statSync(f).mtimeMs >= since);
} catch {
  console.error(`No Claude Code sessions at ${dir}`);
  process.exit(1);
}

for (const file of files) {
  const counts = { user: 0, correction: 0, bash: 0, edit: 0, tool: 0, skill: 0, error: 0 };
  let session = null, first = null, last = null, branch = null;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.isSidechain || e.isMeta || !e.message) continue;
    session ??= e.sessionId;
    branch = e.gitBranch ?? branch;
    const t = e.timestamp;
    first ??= t; last = t ?? last;
    const base = { session: e.sessionId, t, branch };
    if (e.type === "user") {
      for (const c of Array.isArray(e.message.content) ? e.message.content : []) {
        if (c.type !== "tool_result" || !c.is_error) continue;
        counts.error++;
        emit({ ...base, kind: "error", text: textOf(c.content).split("\n")[0].slice(0, 120) });
      }
      const text = textOf(e.message.content).trim();
      if (!text || text.startsWith("<") || text.startsWith("Caveat:")) continue;
      const kind = CORRECTION.test(text) ? "correction" : "user";
      counts[kind]++;
      emit({ ...base, kind, text: text.slice(0, 400) });
    } else if (e.type === "assistant" && Array.isArray(e.message.content)) {
      for (const c of e.message.content) {
        if (c.type !== "tool_use") continue;
        const input = c.input ?? {};
        if (c.name === "Bash") { counts.bash++; emit({ ...base, kind: "bash", text: String(input.command ?? "").slice(0, 300) }); }
        else if (["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(c.name)) { counts.edit++; emit({ ...base, kind: "edit", text: input.file_path ?? input.notebook_path }); }
        else if (c.name === "Skill") { counts.skill++; emit({ ...base, kind: "skill", text: input.skill }); }
        else { counts.tool++; emit({ ...base, kind: "tool", text: c.name }); }
      }
    }
  }
  if (session) emit({ session, kind: "summary", first, last, branch, ...counts });
}
if (outPath) out.end(() => console.error(`${files.length} sessions -> ${outPath}`));
