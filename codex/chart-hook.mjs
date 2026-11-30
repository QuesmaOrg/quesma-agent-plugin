#!/usr/bin/env node
// Codex hooks that draw the quesma query answers, as the hooks module does in Claude Code. Codex
// shows a hook's systemMessage, colour codes included ("↳ Hook · …").
//
//   PostToolUse on lake_query and metrics_query: the answer's chart under its call, while the
//   agent works. The payload's tool text ends with "Saved for charting: <path>"; the chart is drawn
//   from that file, and the path is kept for the turn.
//   Stop: every chart of the turn again, below the answer. Codex folds a finished turn's calls
//   away, as Claude Code moves the answering chart below the answer.
//
// Nothing to draw (an error, a refusal, a turn without queries): no output.

import { appendFileSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { WriteStream } from "node:tty";
import { CACHE_DIR } from "../server/paths.mjs";

let payload;
try {
  payload = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}

// The turn's charts, one path a line, owner-only as the results are.
const dir = join(CACHE_DIR, "codex");
const turnFile = join(dir, `${String(payload.session_id ?? "session").replace(/[^\w-]/g, "")}.paths`);

let paths = [];
if (payload.hook_event_name === "Stop") {
  try {
    paths = [...new Set(readFileSync(turnFile, "utf8").split("\n").filter(Boolean))];
  } catch {}
  rmSync(turnFile, { force: true });
} else {
  const text = (payload.tool_response?.content ?? []).map((c) => c?.text ?? "").join("\n");
  const path = /Saved for charting: (.+\.json)\s*$/m.exec(text)?.[1];
  if (path) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    appendFileSync(turnFile, path + "\n", { mode: 0o600 });
    paths = [path];
  }
}
if (!paths.length) process.exit(0);

// The hook's own output is a pipe; the terminal Codex runs in gives the width. Codex indents the
// message under the call, hence the margin.
let columns = 0;
try {
  columns = new WriteStream(openSync("/dev/tty", "w")).columns ?? 0;
} catch {}
const width = Math.max(60, Math.min(110, (columns || 102) - 6));

// term.mjs decides on colour when it loads.
if (!process.env.NO_COLOR) process.env.FORCE_COLOR = "1";
const { renderTerm } = await import("../scripts/chart-term.mjs");

const charts = [];
for (const path of paths) {
  try {
    const data = JSON.parse(readFileSync(path, "utf8"));
    charts.push(renderTerm(data, data.graph_type ?? "table", width).trimEnd());
  } catch {}
}
if (charts.length) process.stdout.write(JSON.stringify({ systemMessage: charts.join("\n\n") }));
