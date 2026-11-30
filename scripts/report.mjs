#!/usr/bin/env node
// Prints a skill's findings as a terminal report: colored in a terminal window, plain symbols and
// layout under Claude Code's `!`. The skills write their findings as JSON (shape below) and hand
// the user the command.
//
//   node scripts/report.mjs <findings.json>
//
// {
//   "kind": "instruction-audit" | "doc-audit" | "automation-audit"   (rule-compliance, instruction-hygiene and
//           instruction-review: reports from before those skills merged into instruction-audit),
//   "repo": "acme-app",
//   "scope": "10 sessions · Oct 13 to 20 · 112 rules",
//   "items": [{
//     "status": "followed" | "skipped" | "unused" | "untestable" | "stale" | "duplicate" | "conflict" | "vague" | "proposal"
//               | "script" | "hook" | "skill" | "exists" | "rejected"   (automation-audit),
//     "id": "AGENTS.md:58",
//     "rule": "make check is the commit gate",
//     "detail": "skipped in 3 of 11 commits",
//     "evidence": ["ab12…", "cd34…"],
//     "action": "reword: ...",
//     "change": "...", "tradeoff": "..."           (proposals)
//   }]
// }
//
// Colors, and when they show: scripts/term.mjs.

import { readFileSync } from "node:fs";
import { PALETTE, paint, bold, dim, visible, termWidth } from "./term.mjs";

const file = process.argv[2];
if (!file) {
  console.error("usage: node scripts/report.mjs <findings.json>");
  process.exit(1);
}
const report = JSON.parse(readFileSync(file, "utf8"));

const width = termWidth();

const STATUS = {
  followed: { mark: "✔", label: "followed", hex: PALETTE.good },
  skipped: { mark: "✖", label: "skipped", hex: PALETTE.bad },
  unused: { mark: "·", label: "not exercised", hex: PALETTE.muted },
  untestable: { mark: "?", label: "untestable", hex: PALETTE.ice },
  stale: { mark: "⚠", label: "stale", hex: PALETTE.warn },
  duplicate: { mark: "≡", label: "duplicate", hex: PALETTE.blue },
  conflict: { mark: "⇄", label: "conflict", hex: PALETTE.bad },
  vague: { mark: "~", label: "vague", hex: PALETTE.warn },
  proposal: { mark: "✚", label: "proposal", hex: PALETTE.accent },
  script: { mark: "›", label: "script", hex: PALETTE.good },
  hook: { mark: "↯", label: "hook", hex: PALETTE.warn },
  skill: { mark: "✦", label: "skill", hex: PALETTE.accent },
  exists: { mark: "↺", label: "already there", hex: PALETTE.sage },
  rejected: { mark: "×", label: "rejected", hex: PALETTE.muted },
  wrong: { mark: "✖", label: "wrong", hex: PALETTE.bad },
  missing: { mark: "∅", label: "missing", hex: PALETTE.sage },
};

const ORDER = ["conflict", "wrong", "skipped", "stale", "missing", "duplicate", "vague", "proposal", "script", "hook", "skill", "exists", "untestable", "followed", "unused", "rejected"];

const TITLES = {
  "rule-compliance": "Rule compliance",
  "instruction-hygiene": "Instruction hygiene",
  "instruction-review": "Instruction review",
  "instruction-audit": "Instruction audit",
  "doc-audit": "Documentation audit",
  "automation-audit": "Automation audit",
};

function wrap(text, indent, max) {
  const out = [];
  let line = "";
  for (const word of String(text).split(/\s+/)) {
    if (line && visible(line).length + 1 + visible(word).length > max - indent) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out.map((l) => " ".repeat(indent) + l);
}

const items = report.items ?? [];
const counts = Object.fromEntries(ORDER.map((s) => [s, items.filter((i) => i.status === s).length]));
const idWidth = Math.min(Math.max(12, ...items.map((i) => (i.id ?? "").length)) + 2, 30);

const lines = [];
const title = TITLES[report.kind] ?? report.kind ?? "Report";
lines.push("");
lines.push(` ${paint(PALETTE.accent, "◆ Quesma", { bold: true })}  ${bold(title)}  ${dim(report.repo ?? "")}`);
if (report.scope) lines.push(` ${dim(report.scope)}`);
lines.push(" " + dim("─".repeat(width - 2)));

const tally = ORDER.filter((s) => counts[s])
  .map((s) => `${paint(STATUS[s].hex, STATUS[s].mark, { bold: true })} ${paint(STATUS[s].hex, STATUS[s].label)} ${bold(String(counts[s]))}`);
if (tally.length) lines.push(" " + tally.join(dim("   ")));

const total = items.length;
if (total) {
  const barWidth = width - 4;
  let bar = "";
  for (const s of ORDER) {
    const n = Math.round((counts[s] / total) * barWidth);
    if (n) bar += paint(STATUS[s].hex, (s === "unused" ? "░" : "█").repeat(n));
  }
  lines.push(" " + bar);
}

for (const status of ORDER) {
  const group = items.filter((i) => i.status === status);
  if (!group.length) continue;
  const st = STATUS[status];
  lines.push("");
  lines.push(` ${paint(st.hex, `${st.mark} ${st.label.toUpperCase()}`, { bold: true })} ${dim(`(${group.length})`)}`);
  for (const i of group) {
    const id = paint(PALETTE.ice, (i.id ?? "").padEnd(idWidth));
    const head = wrap(i.rule ?? "", 0, width - idWidth - 5);
    lines.push(`  ${paint(st.hex, st.mark)} ${id}${head[0] ?? ""}`);
    for (const more of head.slice(1)) lines.push(" ".repeat(idWidth + 4) + more);
    const pad = idWidth + 4;
    if (i.detail) for (const l of wrap(i.detail, pad, width)) lines.push(paint(st.hex, l));
    if (i.change) for (const l of wrap(`${bold("change")}  ${i.change}`, pad, width)) lines.push(l);
    if (i.evidence?.length) for (const l of wrap(`${dim("evidence")} ${i.evidence.join(", ")}`, pad, width)) lines.push(dim(l));
    if (i.tradeoff) for (const l of wrap(`${dim("trade-off")} ${i.tradeoff}`, pad, width)) lines.push(dim(l));
    if (i.action) for (const l of wrap(`${paint(PALETTE.accent, "→")} ${i.action}`, pad, width)) lines.push(l);
  }
}

lines.push("");
lines.push(" " + dim("─".repeat(width - 2)));
if (report.next) lines.push(` ${paint(PALETTE.accent, "→")} ${report.next}`);
lines.push("");
process.stdout.write(lines.join("\n") + "\n");
