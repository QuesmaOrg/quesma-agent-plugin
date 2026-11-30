// A saved query answer drawn as the hooks module draws it under the tool call in Claude Code
// (hooks/views.tsx QueryPane), as terminal text with colour codes: for hosts without the hooks
// module, the Codex CLI first. Colour only: series are told apart by colour alone, as in Claude
// Code, so chart.mjs keeps its own fill characters when there is no colour.

import { paint } from "./term.mjs";
import { INK } from "../hooks/tokens.ts";
import { bar, braille, columnHeading, displayWidth, fmtCell, fmtDate, fmtMoney, fmtNumber, heading, isDate, isMoney, pad, splitCells, toNumber } from "../hooks/format.ts";
import { ENDPOINT, note, splitSeries, tablePalette, valueColumn } from "../hooks/series.ts";

const c = (hex, s, opts) => (s ? paint(hex, s, opts) : "");

function header(kicker, title, sub) {
  const out = [`${c(INK.accentHot, "◆ Quesma", { bold: true })}${c(INK.muted, `  ${kicker ?? ""}`)}`, c(INK.text1, title, { bold: true })];
  if (sub) out.push(c(INK.muted, sub));
  return [...out, ""];
}

function figure(v, column) {
  const n = toNumber(v);
  if (n !== null && isMoney(column)) return { text: `eq$ ${fmtMoney(n)}`, ink: `${c(INK.eq, "eq$ ")}${c(INK.text1, fmtMoney(n), { bold: true })}` };
  const t = fmtCell(v, column);
  return { text: t, ink: c(INK.text1, t, { bold: true }) };
}

function stat(v, width) {
  const row = v.rows[0] ?? [];
  const tiles = v.columns.map((col, i) => {
    const label = heading(col);
    const f = figure(row[i] ?? null, col);
    const inner = Math.max(14, displayWidth(label), displayWidth(f.text));
    const line = (ink, text) => `${c(INK.border, "│")} ${ink}${" ".repeat(inner - displayWidth(text))} ${c(INK.border, "│")}`;
    return {
      w: inner + 4,
      lines: [
        c(INK.border, `┌${"─".repeat(inner + 2)}┐`),
        line(c(INK.muted, label), label),
        line(f.ink, f.text),
        c(INK.border, `└${"─".repeat(inner + 2)}┘`),
      ],
    };
  });
  const out = [];
  for (let i = 0; i < tiles.length;) {
    const row = [];
    let used = 0;
    while (i < tiles.length && (row.length === 0 || used + 1 + tiles[i].w <= width)) {
      used += (row.length ? 1 : 0) + tiles[i].w;
      row.push(tiles[i++]);
    }
    for (let l = 0; l < 4; l++) out.push(row.map((t) => t.lines[l]).join(" "));
  }
  return out;
}

function bars(v, width) {
  const vi = valueColumn(v);
  const rows = [...v.rows].sort((a, b) => (toNumber(b[vi]) ?? -Infinity) - (toNumber(a[vi]) ?? -Infinity)).slice(0, 40);
  const max = Math.max(...rows.map((r) => toNumber(r[vi]) ?? 0), 0);
  const labels = rows.map((r) => fmtCell(r[0], v.columns[0]));
  const figures = rows.map((r) => fmtCell(r[vi], v.columns[vi]));
  const lw = Math.max(Math.min(Math.max(...labels.map(displayWidth), 4), Math.floor(width * 0.35)), displayWidth(heading(v.columns[0])));
  const fw = Math.max(...figures.map((f) => f.length), 1);
  const bw = Math.max(6, width - lw - fw - 3);
  const out = [c(INK.muted, `${pad(heading(v.columns[0]), lw)} ${pad(columnHeading(v.columns[vi]), bw + fw + 1, true)}`)];
  rows.forEach((r, i) => {
    out.push(`${c(INK.text2, `${pad(labels[i], lw)} `)}${c(INK.chart, bar(toNumber(r[vi]) ?? 0, max, bw).padEnd(bw))}${c(INK.text1, ` ${(figures[i] ?? "").padStart(fw)}`)}`);
  });
  if (v.rows.length > rows.length) out.push(c(INK.muted, `${v.rows.length - rows.length} more rows`));
  return out;
}

const legend = (series) => series.map((s) => `${c(s.color, "■ ")}${c(INK.text2, `${s.name}   `)}`).join("");

function stacked(v, width, byTime) {
  const { keys, series, vi } = splitSeries(v);
  const totals = new Map(keys.map((k) => [k, series.reduce((sum, s) => sum + (s.byKey.get(k) ?? 0), 0)]));
  const order = byTime ? keys : [...keys].sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0));
  const shown = order.slice(0, 40);
  const labels = shown.map((k) => fmtCell(k, v.columns[0]));
  const money = isMoney(v.columns[vi]);
  const max = Math.max(...shown.map((k) => totals.get(k) ?? 0), 0);
  const shares = /pct|percent|share/i.test(v.columns[vi] ?? "") || shown.every((k) => Math.abs((totals.get(k) ?? 0) - 100) < 1.5);
  const lead = (k) => {
    const top = [...series].sort((a, b) => (b.byKey.get(k) ?? 0) - (a.byKey.get(k) ?? 0))[0];
    const total = totals.get(k) ?? 0;
    return top && total > 0 ? { color: top.color, text: `${Math.round(((top.byKey.get(k) ?? 0) / total) * 100)}% ${top.name}` } : { color: INK.muted, text: "" };
  };
  const figures = shown.map((k) => (shares ? lead(k).text : money ? fmtMoney(totals.get(k) ?? 0) : fmtNumber(totals.get(k) ?? 0)));
  const lw = Math.min(Math.max(...labels.map(displayWidth), 4), Math.floor(width * 0.3));
  const unit = money && !shares ? columnHeading(v.columns[vi]) : "";
  const fw = Math.max(Math.min(Math.max(...figures.map(displayWidth), 1), shares ? 24 : 16), displayWidth(unit));
  const bw = Math.max(6, width - lw - fw - 3);
  const out = [legend(series), ""];
  if (unit) out.push(c(INK.muted, `${"".padStart(lw + 1 + bw + 1)}${pad(unit, fw, true)}`));
  shown.forEach((k, i) => {
    const cells = splitCells(series.map((s) => s.byKey.get(k) ?? 0), shares || max <= 0 ? bw : Math.round(((totals.get(k) ?? 0) / max) * bw));
    const drawn = series.map((s, si) => c(s.color, " ".repeat(cells[si] ?? 0), { bg: true })).join("");
    const used = cells.reduce((a, b) => a + b, 0);
    out.push(`${c(INK.text2, `${pad(labels[i], lw)} `)}${drawn}${" ".repeat(Math.max(0, bw - used))} ${c(shares ? lead(k).color : INK.text1, pad(figures[i], fw, !shares))}`);
  });
  return out;
}

function line(v, width) {
  const { keys, series, vi } = splitSeries(v);
  const money = isMoney(v.columns[vi]);
  const fmt = (n) => (money ? fmtMoney(n) : fmtNumber(n));
  const lines = series.map((s) => keys.map((k) => s.byKey.get(k) ?? 0));
  const all = lines.flat();
  const hi = Math.max(...all, 0);
  const lo = Math.min(...all, 0);
  const axis = Math.max(fmt(hi).length, fmt(lo).length, money ? 4 : 1) + 1;
  const plotWidth = Math.max(10, width - axis - 2);
  const height = 8;
  const grid = braille(lines, plotWidth, height, lo, hi);
  const colorOf = (s) => (series.length > 1 ? series[s]?.color ?? INK.chart : INK.chart);
  const first = keys[0] ?? "";
  const last = keys.at(-1) ?? "";
  const when = (k) => (isDate(k) ? fmtDate(k) : k);
  const out = [];
  if (series.length > 1) out.push(legend(series));
  if (money) out.push(c(INK.muted, columnHeading(v.columns[vi])));
  grid.forEach((row, r) => {
    let text = "";
    let run = "";
    let ink = "";
    for (const cell of row) {
      const color = cell.series < 0 ? INK.grid : colorOf(cell.series);
      if (color !== ink && run) (text += c(ink, run)), (run = "");
      ink = color;
      run += cell.ch;
    }
    text += c(ink, run);
    const label = r === 0 ? fmt(hi) : r === height - 1 ? fmt(lo) : "";
    out.push(`${c(INK.muted, `${label.padStart(axis)} `)}${c(INK.axis, "│")}${text}`);
  });
  out.push(c(INK.axis, `${"".padStart(axis + 1)}└${"─".repeat(plotWidth)}`));
  out.push(c(INK.muted, `${"".padStart(axis + 2)}${pad(when(first), Math.max(0, plotWidth - displayWidth(when(last))))}${when(last)}`));
  return out;
}

function table(v, width) {
  const rows = v.rows.slice(0, 200);
  const numeric = v.columns.map((_, i) => rows.length > 0 && rows.every((r) => r[i] === null || toNumber(r[i]) !== null));
  const cells = rows.map((r) => r.map((x, i) => fmtCell(x, v.columns[i])));
  const valueAt = numeric.lastIndexOf(true);
  const meter = valueAt > 0 && rows.length > 1 ? 12 : 0;
  const peak = Math.max(...rows.map((r) => toNumber(r[valueAt]) ?? 0), 0);
  const palette = tablePalette(v.columns, rows, numeric);
  const natural = v.columns.map((col, i) => Math.max(columnHeading(col).length, ...cells.map((r) => displayWidth(r[i] ?? ""))) + (i === valueAt ? meter : 0));
  const budget = width - (v.columns.length - 1) * 2;
  const fixed = natural.reduce((sum, n, i) => sum + (numeric[i] ? n : 0), 0);
  const flexible = natural.reduce((sum, n, i) => sum + (numeric[i] ? 0 : n), 0);
  const floor = natural.map((n, i) => (numeric[i] ? n : Math.max(Math.min(n, 6), displayWidth(columnHeading(v.columns[i])))));
  const widths = [...natural];
  let over = fixed + flexible - budget;
  while (over > 0) {
    let widest = -1;
    for (let i = 0; i < widths.length; i++) {
      if (numeric[i] || widths[i] <= floor[i]) continue;
      if (widest < 0 || widths[i] > widths[widest]) widest = i;
    }
    if (widest < 0) break;
    widths[widest]--;
    over--;
  }
  const w = (i) => widths[i] ?? 4;
  const ink = (i, value) => palette[i]?.get(value) ?? (i === 0 || numeric[i] ? INK.text1 : INK.text2);
  const out = [
    c(INK.muted, v.columns.map((col, i) => pad(columnHeading(col), w(i), numeric[i])).join("  ")),
    c(INK.grid, "─".repeat(Math.min(width, widths.reduce((a, b) => a + b + 2, -2)))),
  ];
  cells.forEach((r, ri) => {
    out.push(r.map((cell, i) => {
      const gap = i < r.length - 1 ? "  " : "";
      if (i === valueAt && meter) {
        const fill = bar(toNumber(rows[ri]?.[i] ?? null) ?? 0, peak, meter - 2);
        return `${c(INK.chart, fill)}${c(INK.grid, "·".repeat(Math.max(0, meter - 2 - [...fill].length)))}${c(INK.text1, pad(cell, w(i) - meter + 2, true))}${gap}`;
      }
      return `${c(ink(i, String(rows[ri]?.[i] ?? "")), pad(cell, w(i), numeric[i]))}${gap}`;
    }).join(""));
  });
  if (v.rows.length > rows.length) out.push(c(INK.muted, `${v.rows.length - rows.length} more rows`));
  return out;
}

export function renderTerm(data, graph, width) {
  const v = { title: data.title || "Query", columns: data.columns ?? [], rows: data.rows ?? [] };
  const body = data.error
    ? [c(INK.bad, data.error)]
    : !v.rows.length
      ? [c(INK.muted, "No rows.")]
      : graph === "stat" ? stat(v, width)
        : graph === "bar" ? bars(v, width)
          : graph === "line" ? line(v, width)
            : graph === "stacked_bar" ? stacked(v, width, false)
              : graph === "time_stacked_bar" ? stacked(v, width, true)
                : table(v, width);
  return [...header(ENDPOINT[data.endpoint], v.title, data.error ? undefined : note(v.rows.length, data.elapsed_ms)), ...body].join("\n") + "\n";
}
