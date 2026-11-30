#!/usr/bin/env node
// Draws a query answer in the terminal: the file the quesma MCP server saves after every
// lake_query and metrics_query ("Saved for charting: <path>").
//
//   node scripts/chart.mjs <result.json> [--type bar] [--width 90]
//   node scripts/chart.mjs <result.json> --html <out.html>     the same answer as an HTML fragment
//                                                              (chart-html.mjs), for the Codex app
//   node scripts/chart.mjs <result.json> --open <out.html>     the text chart, and the HTML as a
//                                                              page opened in the browser: Codex CLI
//
// {title, graph_type, sql, columns: [...], rows: [[...], ...]}
//
//   stat              one row of headline numbers
//   bar               (category, value), drawn in the order given
//   stacked_bar       (category, series, value)
//   line              (time, value), or (time, series, value) as one sparkline per series
//   time_stacked_bar  (time, series, value)
//   table             anything else, and the fallback when the columns do not fit the type
//
// Colors, and when they show: scripts/term.mjs. With them the chart is the hooks module's
// (chart-term.mjs); without them each series has its own fill character, so a chart still reads
// under Claude Code's `!` and in a code block.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { PALETTE, color, paint, bold, dim, visible, termWidth } from "./term.mjs";
import { writeHtml } from "./chart-html.mjs";
import { renderTerm } from "./chart-term.mjs";

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const file = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!file) {
  console.error("usage: node scripts/chart.mjs <result.json> [--type bar] [--width 90] [--html <out.html> | --open <out.html>]");
  process.exit(1);
}
const data = JSON.parse(readFileSync(file, "utf8"));
const width = Number(opt("width")) || termWidth(100);
const type = opt("type") ?? data.graph_type ?? "table";
const columns = data.columns ?? [];
const rows = data.rows ?? [];

// The Codex app shows the fragment where the answer carries this line.
if (opt("html")) {
  console.log(`visualize${JSON.stringify({ path: writeHtml(data, type, opt("html")) })}`);
  process.exit(0);
}

// The browser gets the page in colour; the terminal keeps the text chart below.
let opened = "";
if (opt("open")) {
  const page = writeHtml(data, type, opt("open"), { standalone: true });
  const [cmd, ...argv] = process.platform === "darwin" ? ["open", page] : process.platform === "win32" ? ["cmd", "/c", "start", "", page] : ["xdg-open", page];
  const ok = await new Promise((done) => {
    const p = spawn(cmd, argv, { stdio: "ignore" });
    p.on("error", () => done(false));
    p.on("exit", (code) => done(code === 0));
  });
  opened = ok ? `Opened in the browser: ${page}` : `Open in a browser: ${page}`;
}

// With colour, the chart as the hooks module draws it in Claude Code; without, fill characters
// tell the series apart, below.
if (color) {
  process.stdout.write(renderTerm(data, type, width) + (opened ? `\n${dim(opened)}\n` : ""));
  process.exit(0);
}

const SERIES = [
  { hex: PALETTE.accent, fill: "█" },
  { hex: PALETTE.blue, fill: "▓" },
  { hex: PALETTE.good, fill: "▒" },
  { hex: PALETTE.warn, fill: "░" },
  { hex: PALETTE.ice, fill: "▞" },
  { hex: PALETTE.sage, fill: "▪" },
  { hex: PALETTE.muted, fill: "·" },
];
const MAX_SERIES = SERIES.length - 1; // the last one is "other"
const EIGHTHS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];
const RISE = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];

// ---- columns and numbers

const num = (v) => (v === null || v === "" || typeof v === "boolean" ? NaN : Number(v));
const isTime = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);
const numeric = columns.map((_, c) => rows.length > 0 && rows.every((r) => r[c] === null || (Number.isFinite(num(r[c])) && !isTime(r[c]))));
const money = columns.map((name) => /cost|usd|spend|price|dollar/i.test(name));
const firstText = (skip = -1) => columns.findIndex((_, c) => !numeric[c] && c !== skip);
const lastNumber = () => numeric.lastIndexOf(true);

function full(v, c) {
  const n = num(v);
  if (!Number.isFinite(n)) return v === null || v === undefined ? "–" : String(v);
  const s = Number.isInteger(n) && !money[c]
    ? n.toLocaleString("en-US")
    : n.toLocaleString("en-US", { minimumFractionDigits: money[c] || Math.abs(n) >= 100 ? 2 : 0, maximumFractionDigits: 2 });
  return money[c] ? `$${s}` : s;
}

function compact(n, c) {
  const a = Math.abs(n);
  const [d, u] = a >= 1e9 ? [1e9, "B"] : a >= 1e6 ? [1e6, "M"] : a >= 1e3 ? [1e3, "k"] : [1, ""];
  const v = n / d;
  const s = `${Number.isInteger(v) ? v : v.toFixed(Math.abs(v) >= 100 ? 0 : 1)}${u}`;
  return money[c] ? `$${s}` : s;
}

const shortTime = (v) => (isTime(v) ? (/T|\s\d\d:/.test(v) && !/[T\s]00:00(:00)?/.test(v) ? v.slice(5, 16).replace("T", " ") : v.slice(0, 10)) : String(v));
const fit = (s, w) => (visible(s).length > w ? s.slice(0, Math.max(0, w - 1)) + "…" : s + " ".repeat(w - visible(s).length));
const fitLeft = (s, w) => " ".repeat(Math.max(0, w - visible(s).length)) + s;

function hbar(value, max, w, hex) {
  if (max <= 0 || value <= 0) return "";
  const eighths = Math.round((value / max) * w * 8);
  return paint(hex, "█".repeat(Math.floor(eighths / 8)) + EIGHTHS[eighths % 8]);
}

// Pivots (x, series, value) rows. Series beyond the palette fold into "other", biggest kept.
function pivot(xc, sc, vc) {
  const xs = [];
  const totals = new Map();
  const cells = new Map();
  for (const r of rows) {
    const x = String(r[xc]);
    const s = String(r[sc] ?? "–");
    const v = num(r[vc]) || 0;
    if (!cells.has(x)) { cells.set(x, new Map()); xs.push(x); }
    cells.get(x).set(s, (cells.get(x).get(s) ?? 0) + v);
    totals.set(s, (totals.get(s) ?? 0) + v);
  }
  let series = [...totals.keys()].sort((a, b) => totals.get(b) - totals.get(a));
  if (series.length > MAX_SERIES + 1) {
    const kept = new Set(series.slice(0, MAX_SERIES));
    for (const m of cells.values())
      for (const [s, v] of [...m]) if (!kept.has(s)) { m.delete(s); m.set("other", (m.get("other") ?? 0) + v); }
    series = [...kept, "other"];
  }
  if (xs.every(isTime)) xs.sort();
  return { xs, series, value: (x, s) => cells.get(x)?.get(s) ?? 0 };
}

function legend(series) {
  return " " + series.map((s, i) => `${paint(SERIES[i].hex, SERIES[i].fill.repeat(2))} ${s}`).join(dim("   "));
}

// Groups points so they fit the plot width. Returns [{label, value(s)}], summed: the rows are
// counts and money in practice, and the footer says how many points each column holds.
function bucket(xs, plotWidth) {
  const per = Math.max(1, Math.ceil(xs.length / plotWidth));
  const groups = [];
  for (let i = 0; i < xs.length; i += per) groups.push(xs.slice(i, i + per));
  return { groups, per };
}

function xAxis(labels, colW, indent) {
  const total = labels.length * colW;
  const line = Array(total).fill(" ");
  const put = (i, text) => {
    let at = Math.min(Math.max(0, i * colW + Math.floor(colW / 2) - Math.floor(text.length / 2)), total - text.length);
    for (let k = 0; k < text.length && at + k < total; k++) line[at + k] = text[k];
  };
  const marks = labels.length > 2 ? [0, Math.floor((labels.length - 1) / 2), labels.length - 1] : labels.map((_, i) => i);
  for (const i of marks) put(i, labels[i]);
  return " ".repeat(indent) + dim(line.join("").trimEnd());
}

// ---- renderers: each returns lines, or null when the columns do not fit

function stat() {
  if (!rows.length) return null;
  const cells = columns.map((name, c) => ({ label: name.replace(/_/g, " "), value: numeric[c] ? full(rows[0][c], c) : shortTime(rows[0][c] ?? "–") }));
  const out = [];
  let labels = " ", values = " ";
  for (const { label, value } of cells) {
    const w = Math.max(label.length, value.length) + 4;
    if (visible(values).length + w > width) { out.push(labels, values, ""); labels = " "; values = " "; }
    labels += dim(fit(label, w));
    values += bold(paint(PALETTE.text, fit(value, w)));
  }
  out.push(labels, values);
  return out;
}

function bar() {
  const lc = firstText(), vc = lastNumber();
  if (lc < 0 || vc < 0) return null;
  const shown = rows.slice(0, 40);
  const max = Math.max(0, ...shown.map((r) => num(r[vc]) || 0));
  const labelW = Math.min(28, Math.max(...shown.map((r) => String(r[lc] ?? "–").length)));
  const valueW = Math.max(...shown.map((r) => full(r[vc], vc).length));
  const barW = Math.max(10, width - labelW - valueW - 5);
  const out = shown.map((r) => {
    const v = num(r[vc]) || 0;
    const b = hbar(v, max, barW, PALETTE.accent);
    return ` ${fit(String(r[lc] ?? "–"), labelW)}  ${b}${" ".repeat(Math.max(0, barW - visible(b).length))} ${fitLeft(full(r[vc], vc), valueW)}`;
  });
  if (rows.length > shown.length) out.push(dim(` … ${rows.length - shown.length} more rows`));
  out.push(dim(` ${columns[vc]}`));
  return out;
}

function stackedBar() {
  const xc = firstText(), sc = firstText(xc), vc = lastNumber();
  if (xc < 0 || sc < 0 || vc < 0) return null;
  const { xs, series, value } = pivot(xc, sc, vc);
  const shown = xs.slice(0, 40);
  const total = (x) => series.reduce((a, s) => a + value(x, s), 0);
  const max = Math.max(0, ...shown.map(total));
  const labelW = Math.min(28, Math.max(...shown.map((x) => x.length)));
  const valueW = Math.max(...shown.map((x) => full(total(x), vc).length));
  const barW = Math.max(10, width - labelW - valueW - 5);
  const out = [legend(series), ""];
  for (const x of shown) {
    let bar = "", acc = 0, drawn = 0;
    series.forEach((s, i) => {
      acc += value(x, s);
      const upto = max > 0 ? Math.round((acc / max) * barW) : 0;
      if (upto > drawn) bar += paint(SERIES[i].hex, SERIES[i].fill.repeat(upto - drawn));
      drawn = Math.max(drawn, upto);
    });
    out.push(` ${fit(shortTime(x), labelW)}  ${bar}${" ".repeat(Math.max(0, barW - drawn))} ${fitLeft(full(total(x), vc), valueW)}`);
  }
  if (xs.length > shown.length) out.push(dim(` … ${xs.length - shown.length} more`));
  out.push(dim(` ${columns[vc]}`));
  return out;
}

const HEIGHT = 10;

function columnsChart(xs, stacks, series, vc, footer) {
  const axisW = Math.max(...[0, ...stacks.map((s) => s.reduce((a, b) => a + b, 0))].map((v) => compact(v, vc).length)) + 1;
  const plotW = width - axisW - 3;
  const colW = Math.max(1, Math.min(4, Math.floor(plotW / xs.length)));
  const max = Math.max(...stacks.map((s) => s.reduce((a, b) => a + b, 0)));
  const out = [];
  if (series.length > 1) out.push(legend(series), "");
  for (let row = HEIGHT - 1; row >= 0; row--) {
    const tick = row === HEIGHT - 1 ? compact(max, vc) : row === Math.floor((HEIGHT - 1) / 2) ? compact((max * (row + 1)) / HEIGHT, vc) : row === 0 ? "0" : "";
    let line = ` ${fitLeft(dim(tick), axisW)} ${dim("┤")}`;
    for (const stack of stacks) {
      let cell = " ";
      if (max > 0 && series.length === 1) {
        const units = Math.round((stack[0] / max) * HEIGHT * 8) - row * 8;
        cell = units >= 8 ? "█" : units > 0 ? RISE[units - 1] : " ";
        cell = paint(SERIES[0].hex, cell.repeat(Math.max(1, colW - (colW > 1 ? 1 : 0))));
      } else if (max > 0) {
        let acc = 0, which = -1;
        for (let i = 0; i < stack.length; i++) {
          acc += stack[i];
          if (Math.round((acc / max) * HEIGHT) > row) { which = i; break; }
        }
        const w = Math.max(1, colW - (colW > 1 ? 1 : 0));
        cell = which >= 0 ? paint(SERIES[which].hex, SERIES[which].fill.repeat(w)) : " ".repeat(w);
      }
      line += cell + (colW > 1 ? " " : "");
    }
    out.push(line.trimEnd());
  }
  out.push(` ${" ".repeat(axisW)} ${dim("└" + "─".repeat(Math.min(plotW, xs.length * colW)))}`);
  out.push(xAxis(xs.map(shortTime), colW, axisW + 3));
  out.push(dim(` ${footer}`));
  return out;
}

function line() {
  const xc = columns.findIndex((_, c) => !numeric[c]);
  const vc = lastNumber();
  if (xc < 0 || vc < 0) return null;
  const sc = firstText(xc);
  if (sc >= 0) return sparklines(xc, sc, vc);
  const points = rows.map((r) => [String(r[xc]), num(r[vc]) || 0]);
  if (points.every(([x]) => isTime(x))) points.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const { groups, per } = bucket(points, width - 12);
  const xs = groups.map((g) => g[0][0]);
  const stacks = groups.map((g) => [g.reduce((a, [, v]) => a + v, 0)]);
  const sum = points.reduce((a, [, v]) => a + v, 0);
  const peak = points.reduce((a, p) => (p[1] > a[1] ? p : a), points[0]);
  return columnsChart(xs, stacks, [columns[vc]], vc,
    `${columns[vc]} · total ${full(sum, vc)} · peak ${full(peak[1], vc)} on ${shortTime(peak[0])}${per > 1 ? ` · each column sums ${per} rows` : ""}`);
}

function sparklines(xc, sc, vc) {
  const { xs, series, value } = pivot(xc, sc, vc);
  const labelW = Math.min(24, Math.max(...series.map((s) => s.length)));
  const sparkW = Math.max(10, width - labelW - 26);
  const { groups, per } = bucket(xs, sparkW);
  const sum = (s, g) => g.reduce((a, x) => a + value(x, s), 0);
  const max = Math.max(0, ...series.flatMap((s) => groups.map((g) => sum(s, g))));
  const out = [dim(` ${" ".repeat(labelW)}  ${fit(shortTime(xs[0]), Math.floor(groups.length / 2))}${shortTime(xs.at(-1)).padStart(Math.ceil(groups.length / 2))}`)];
  series.forEach((s, i) => {
    const spark = groups.map((g) => {
      const v = sum(s, g);
      return v <= 0 ? " " : RISE[Math.min(7, Math.floor((v / max) * 8))];
    }).join("");
    const total = xs.reduce((a, x) => a + value(x, s), 0);
    out.push(` ${fit(s, labelW)}  ${paint(SERIES[i].hex, spark)}  ${dim("total")} ${full(total, vc)}`);
  });
  out.push(dim(` ${columns[vc]} · one scale for all rows${per > 1 ? ` · each mark sums ${per} points` : ""}`));
  return out;
}

function timeStackedBar() {
  const xc = columns.findIndex((_, c) => !numeric[c]);
  const sc = firstText(xc), vc = lastNumber();
  if (xc < 0 || sc < 0 || vc < 0) return null;
  const { xs, series, value } = pivot(xc, sc, vc);
  const { groups, per } = bucket(xs, width - 12);
  const stacks = groups.map((g) => series.map((s) => g.reduce((a, x) => a + value(x, s), 0)));
  return columnsChart(groups.map((g) => g[0]), stacks, series, vc, `${columns[vc]}${per > 1 ? ` · each column sums ${per} rows` : ""}`);
}

function table() {
  const shown = rows.slice(0, 50);
  const text = shown.map((r) => r.map((v, c) => (numeric[c] ? full(v, c) : shortTime(v ?? "–"))));
  let widths = columns.map((name, c) => Math.min(numeric[c] ? 20 : 32, Math.max(name.length, ...text.map((t) => t[c].length))));
  const out = [];
  out.push(" " + columns.map((n, c) => bold(numeric[c] ? fitLeft(n, widths[c]) : fit(n, widths[c]))).join("  "));
  out.push(" " + dim(widths.map((w) => "─".repeat(w)).join("  ")));
  for (const t of text) out.push(" " + t.map((v, c) => (numeric[c] ? fitLeft(v, widths[c]) : fit(v, widths[c]))).join("  "));
  if (rows.length > shown.length) out.push(dim(` … ${rows.length - shown.length} more rows`));
  return out;
}

const RENDER = { stat, bar, stacked_bar: stackedBar, line, time_stacked_bar: timeStackedBar, table };

// ---- page

const out = [""];
out.push(` ${paint(PALETTE.accent, "◆ Quesma", { bold: true })}  ${bold(data.title ?? "Query")}`);
const meta = [`${rows.length} row${rows.length === 1 ? "" : "s"}`, data.elapsed_ms !== undefined ? `${data.elapsed_ms} ms` : null].filter(Boolean);
out.push(" " + dim(meta.join(" · ")));
out.push(" " + dim("─".repeat(width - 2)));
const body = rows.length ? (RENDER[type] ?? table)() ?? table() : [dim(" no rows")];
out.push(...body, "");
if (opened) out.push(" " + dim(opened), "");
process.stdout.write(out.join("\n") + "\n");
