// A saved query answer as an HTML fragment, for hosts that show inline visualizations instead of
// running a hooks module: the Codex app shows `visualize{"path": …}` in the conversation. The Codex
// CLI prints that line as text, so there chart.mjs --open writes it as a page of its own. Same choices as the hooks module (hooks/views.tsx): the dashboard's
// colours, bars biggest first, share charts led by their largest part, a meter on the figure
// column, agents in their provider colours.
//
//   node scripts/chart.mjs <result.json> --html <out.html>
//
// Text, grid and axis follow the host's theme (--foreground, --muted-foreground, --border), with
// light and dark fallbacks for the browser; marks keep the dashboard's colours in both themes.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { INK } from "../hooks/tokens.ts";
import { columnHeading, fmtCell, fmtDate, fmtMoney, fmtNumber, heading, isDate, isMoney, toNumber } from "../hooks/format.ts";
import { ENDPOINT, splitSeries, tablePalette, valueColumn } from "../hooks/series.ts";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pct = (n) => `${Math.max(0, Math.min(100, n)).toFixed(2)}%`;

// ---- chart types

function stat(v) {
  const row = v.rows[0] ?? [];
  const tiles = v.columns.map((c, i) => {
    const n = toNumber(row[i]);
    const value = n !== null && isMoney(c) ? `<span class="eq">eq$</span> ${esc(fmtMoney(n))}` : esc(fmtCell(row[i] ?? null, c));
    return `<div class="tile"><div class="muted">${esc(heading(c))}</div><div class="figure">${value}</div></div>`;
  });
  return `<div class="tiles">${tiles.join("")}</div>`;
}

function bars(v) {
  const vi = valueColumn(v);
  const rows = [...v.rows].sort((a, b) => (toNumber(b[vi]) ?? -Infinity) - (toNumber(a[vi]) ?? -Infinity)).slice(0, 40);
  const max = Math.max(...rows.map((r) => toNumber(r[vi]) ?? 0), 0);
  const body = rows.map((r) => {
    const n = toNumber(r[vi]) ?? 0;
    const label = fmtCell(r[0], v.columns[0]);
    const figure = fmtCell(r[vi], v.columns[vi]);
    return `<div class="label" title="${esc(label)}">${esc(label)}</div>`
      + `<div class="track"><div class="fill" style="width:${max > 0 ? pct((n / max) * 100) : "0%"};background:${INK.chart}" title="${esc(`${label}: ${figure}`)}"></div></div>`
      + `<div class="num">${esc(figure)}</div>`;
  });
  return `<div class="rows"><div class="muted">${esc(heading(v.columns[0]))}</div><div></div><div class="muted num">${esc(columnHeading(v.columns[vi]))}</div>${body.join("")}</div>${more(v, rows.length)}`;
}

const legend = (series) =>
  `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>`;

function stacked(v, byTime) {
  const { keys, series, vi } = splitSeries(v);
  const totals = new Map(keys.map((k) => [k, series.reduce((sum, s) => sum + (s.byKey.get(k) ?? 0), 0)]));
  const order = byTime ? keys : [...keys].sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0));
  const shown = order.slice(0, 40);
  const money = isMoney(v.columns[vi]);
  const max = Math.max(...shown.map((k) => totals.get(k) ?? 0), 0);
  const shares = /pct|percent|share/i.test(v.columns[vi] ?? "") || shown.every((k) => Math.abs((totals.get(k) ?? 0) - 100) < 1.5);
  const fmt = (n) => (money ? fmtMoney(n) : fmtNumber(n));
  const lead = (k) => {
    const top = [...series].sort((a, b) => (b.byKey.get(k) ?? 0) - (a.byKey.get(k) ?? 0))[0];
    const total = totals.get(k) ?? 0;
    return top && total > 0 ? { color: top.color, text: `${Math.round(((top.byKey.get(k) ?? 0) / total) * 100)}% ${top.name}` } : { color: "", text: "" };
  };
  const body = shown.map((k) => {
    const total = totals.get(k) ?? 0;
    const label = fmtCell(k, v.columns[0]);
    const width = shares || max <= 0 ? 100 : (total / max) * 100;
    const parts = series
      .map((s) => [s, s.byKey.get(k) ?? 0])
      .filter(([, n]) => n > 0 && total > 0)
      .map(([s, n]) => `<div style="width:${pct((n / total) * 100)};background:${s.color}" title="${esc(`${label} · ${s.name}: ${fmt(n)}${shares ? "" : ` (${Math.round((n / total) * 100)}%)`}`)}"></div>`);
    const l = lead(k);
    const figure = shares
      ? `<div class="num lead" style="color:${l.color || "inherit"}">${esc(l.text)}</div>`
      : `<div class="num">${esc(fmt(total))}</div>`;
    return `<div class="label" title="${esc(label)}">${esc(label)}</div><div class="track"><div class="stack" style="width:${pct(width)}">${parts.join("")}</div></div>${figure}`;
  });
  const unit = money && !shares ? columnHeading(v.columns[vi]) : "";
  return legend(series)
    + `<div class="rows">${unit ? `<div></div><div></div><div class="muted num">${esc(unit)}</div>` : ""}${body.join("")}</div>`
    + (order.length > shown.length ? `<p class="muted">${order.length - shown.length} more</p>` : "");
}

function line(v, id) {
  const { keys, series, vi } = splitSeries(v);
  const money = isMoney(v.columns[vi]);
  const fmt = (n) => (money ? fmtMoney(n) : fmtNumber(n));
  const values = series.map((s) => keys.map((k) => s.byKey.get(k) ?? 0));
  const all = values.flat();
  const hi = Math.max(...all, 0);
  const lo = Math.min(...all, 0);
  const span = hi - lo || 1;
  const W = 1000, H = 300;
  const x = (i) => (keys.length === 1 ? W / 2 : (i / (keys.length - 1)) * W);
  const y = (n) => H - ((n - lo) / span) * H;
  const color = (i) => (series.length > 1 ? series[i].color : INK.chart);
  const paths = values.map((vals, i) =>
    `<polyline fill="none" stroke="${color(i)}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="${vals.map((n, j) => `${x(j).toFixed(1)},${y(n).toFixed(1)}`).join(" ")}"/>`);
  const grid = [0, H / 2, H].map((g) => `<line x1="0" x2="${W}" y1="${g}" y2="${g}" class="gridline" vector-effect="non-scaling-stroke"/>`);
  const when = (k) => (isDate(k) ? fmtDate(k) : k);
  // Hover reads the nearest point of every series at the cursor; the data stays in the fragment.
  const data = { keys: keys.map(when), series: series.map((s, i) => ({ name: s.name, color: color(i), values: values[i].map(fmt) })) };
  return (series.length > 1 ? legend(series) : "")
    + (money ? `<div class="muted">${esc(columnHeading(v.columns[vi]))}</div>` : "")
    + `<div class="plot"><div class="yaxis muted num"><span>${esc(fmt(hi))}</span><span>${esc(fmt((hi + lo) / 2))}</span><span>${esc(fmt(lo))}</span></div>`
    + `<div class="area"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(`${heading(v.columns[vi])} from ${when(keys[0] ?? "")} to ${when(keys.at(-1) ?? "")}`)}">${grid.join("")}${paths.join("")}<line class="guide" x1="0" x2="0" y1="0" y2="${H}" vector-effect="non-scaling-stroke" visibility="hidden"/></svg>`
    + `<div class="tip" role="tooltip" hidden></div></div></div>`
    + `<div class="xaxis muted"><span>${esc(when(keys[0] ?? ""))}</span><span>${esc(when(keys.at(-1) ?? ""))}</span></div>`
    + `<script type="application/json" class="series">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`
    + `<script>(() => {
  const root = document.getElementById(${JSON.stringify(id)});
  const area = root.querySelector('.area'), guide = root.querySelector('.guide'), tip = root.querySelector('.tip');
  const d = JSON.parse(root.querySelector('script.series').textContent);
  const n = d.keys.length;
  const hide = () => { tip.hidden = true; guide.setAttribute('visibility', 'hidden'); };
  area.addEventListener('pointermove', (e) => {
    const box = area.getBoundingClientRect();
    const i = n === 1 ? 0 : Math.round(((e.clientX - box.left) / box.width) * (n - 1));
    if (i < 0 || i >= n) return hide();
    const at = n === 1 ? 0.5 : i / (n - 1);
    guide.setAttribute('x1', at * ${W}); guide.setAttribute('x2', at * ${W}); guide.setAttribute('visibility', 'visible');
    tip.replaceChildren();
    const head = document.createElement('div'); head.className = 'muted'; head.textContent = d.keys[i]; tip.append(head);
    for (const s of d.series) {
      const row = document.createElement('div'); const sw = document.createElement('i'); sw.style.background = s.color;
      row.append(sw, document.createTextNode(s.name + '  '), Object.assign(document.createElement('b'), { textContent: s.values[i] }));
      tip.append(row);
    }
    tip.hidden = false;
    tip.style.left = Math.min(Math.max(0, at * box.width + 12), box.width - tip.offsetWidth) + 'px';
  });
  area.addEventListener('pointerleave', hide);
})();</script>`;
}

function table(v) {
  const rows = v.rows.slice(0, 200);
  const numeric = v.columns.map((_, i) => rows.length > 0 && rows.every((r) => r[i] === null || toNumber(r[i]) !== null));
  const valueAt = numeric.lastIndexOf(true);
  const meter = valueAt > 0 && rows.length > 1;
  const peak = Math.max(...rows.map((r) => toNumber(r[valueAt]) ?? 0), 0);
  const palette = tablePalette(v.columns, rows, numeric);
  const head = v.columns.map((c, i) => `<th class="${numeric[i] ? "num" : ""}">${esc(columnHeading(c))}</th>`).join("");
  const body = rows.map((r) => `<tr>${r.map((cell, i) => {
    const text = esc(fmtCell(cell, v.columns[i]));
    if (i === valueAt && meter) {
      const n = toNumber(cell) ?? 0;
      return `<td class="num"><span class="meter"><span class="track"><span class="fill" style="width:${peak > 0 ? pct((n / peak) * 100) : "0%"};background:${INK.chart}"></span></span>${text}</span></td>`;
    }
    const ink = palette[i]?.get(String(cell ?? ""));
    return `<td class="${numeric[i] ? "num" : i === 0 ? "first" : ""}"${ink ? ` style="color:${ink}"` : ""}>${text}</td>`;
  }).join("")}</tr>`).join("");
  return `<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${more(v, rows.length)}`;
}

const more = (v, shown) => (v.rows.length > shown ? `<p class="muted">${v.rows.length - shown} more rows</p>` : "");

// ---- the fragment

const CSS = (id) => `
#${id} { color-scheme: light dark; --q-text: var(--foreground, light-dark(#1f1b17, #ece6dc)); --q-muted: var(--muted-foreground, light-dark(#6b645c, #a7a198)); --q-grid: var(--border, light-dark(#e3ddd4, #302b26)); --q-surface: var(--popover, light-dark(#ffffff, #1d1a17)); color: var(--q-text); font-variant-numeric: tabular-nums; }
#${id} h3 { margin: 0 0 2px; font-weight: 500; }
#${id} .kicker { color: ${INK.accentHot}; font-weight: 500; }
#${id} .muted { color: var(--q-muted); }
#${id} .head { margin-bottom: 12px; }
#${id} .num { text-align: right; white-space: nowrap; }
#${id} .tiles { display: flex; flex-wrap: wrap; gap: 8px; }
#${id} .tile { border: 1px solid var(--q-grid); border-radius: 6px; padding: 8px 12px; min-width: 140px; }
#${id} .figure { font-size: 1.5em; font-weight: 500; }
#${id} .eq { color: light-dark(#4f7896, #b8d0e0); font-size: 0.6em; vertical-align: middle; }
#${id} .rows { display: grid; grid-template-columns: minmax(0, max-content) minmax(80px, 1fr) max-content; gap: 4px 10px; align-items: center; }
#${id} .label { max-width: 32ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#${id} .track { height: 14px; border-radius: 2px; background: color-mix(in srgb, var(--q-grid) 45%, transparent); overflow: hidden; }
#${id} .fill { height: 100%; border-radius: 2px; }
#${id} .stack { display: flex; height: 100%; }
#${id} .lead { font-weight: 500; }
#${id} .legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-bottom: 10px; }
#${id} .legend i, #${id} .tip i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; }
#${id} .plot { display: flex; gap: 8px; height: 220px; }
#${id} .yaxis { display: flex; flex-direction: column; justify-content: space-between; font-size: 12px; min-width: 40px; }
#${id} .area { position: relative; flex: 1; border-left: 1px solid var(--q-grid); border-bottom: 1px solid var(--q-grid); }
#${id} svg { display: block; width: 100%; height: 100%; overflow: visible; }
#${id} .gridline { stroke: var(--q-grid); stroke-width: 1; }
#${id} .guide { stroke: var(--q-muted); stroke-width: 1; }
#${id} .tip { position: absolute; top: 4px; pointer-events: none; background: var(--q-surface); color: var(--popover-foreground, var(--q-text)); border: 1px solid var(--q-grid); border-radius: 6px; padding: 6px 8px; font-size: 12px; white-space: nowrap; }
#${id} .xaxis { display: flex; justify-content: space-between; margin-left: 48px; font-size: 12px; padding-top: 4px; }
#${id} .scroll { overflow-x: auto; }
#${id} table { border-collapse: collapse; width: 100%; }
#${id} th { color: var(--q-muted); font-weight: 400; text-align: left; padding: 4px 10px 6px 0; border-bottom: 1px solid var(--q-grid); }
#${id} td { padding: 4px 10px 4px 0; border-bottom: 1px solid color-mix(in srgb, var(--q-grid) 50%, transparent); }
#${id} th, #${id} td { white-space: nowrap; }
#${id} th.num, #${id} td.num { text-align: right; }
#${id} td.first { font-weight: 500; }
#${id} .meter { display: inline-flex; align-items: center; gap: 8px; }
#${id} .meter .track { display: inline-block; width: 72px; height: 8px; }
#${id} .meter .fill { display: block; }
#${id} .error { color: ${INK.bad}; }
`;

export function renderHtml(data, graph) {
  const v = { title: data.title ?? "Query", columns: data.columns ?? [], rows: data.rows ?? [] };
  const slug = v.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "query";
  const id = `quesma-${slug}-${Math.random().toString(36).slice(2, 8)}`;
  const ms = data.elapsed_ms;
  const meta = [
    ENDPOINT[data.endpoint],
    `${v.rows.length} ${v.rows.length === 1 ? "row" : "rows"}`,
    ms !== undefined ? (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`) : null,
  ].filter(Boolean).join(" · ");
  const body = data.error
    ? `<p class="error">${esc(data.error)}</p>`
    : !v.rows.length
      ? `<p class="muted">No rows.</p>`
      : graph === "stat" ? stat(v)
        : graph === "bar" ? bars(v)
          : graph === "stacked_bar" ? stacked(v, false)
            : graph === "time_stacked_bar" ? stacked(v, true)
              : graph === "line" ? line(v, id)
                : table(v);
  return `<div id="${id}">
<style>${CSS(id)}</style>
<div class="head"><span class="kicker">◆ Quesma</span> <span class="muted">${esc(meta)}</span>
<h3>${esc(v.title)}</h3></div>
${body}
</div>
`;
}

// The fragment as a page of its own, for the browser: the Codex CLI leaves `visualize{…}` as text.
// No host theme there, so the fragment's light and dark fallbacks apply.
const page = (data, graph) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(data.title ?? "Query")} · Quesma</title>
<style>
:root { color-scheme: light dark; }
body { margin: 0; padding: 24px 16px; background: light-dark(#ffffff, #181614); font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 960px; margin: 0 auto; }
</style>
</head>
<body>
<main>
${renderHtml(data, graph)}</main>
</body>
</html>
`;

export function writeHtml(data, graph, out, { standalone = false } = {}) {
  const file = resolve(out);
  // Owner-only, as the saved results are: the rows are the organization's data.
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, standalone ? page(data, graph) : renderHtml(data, graph), { mode: 0o600 });
  return file;
}
