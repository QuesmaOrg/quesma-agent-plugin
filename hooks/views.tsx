import type { EngineInterface, RenderChildren, UiPressArgument } from 'claude-code'

import type { BriefAction, BriefView, Cell, QueryView, ReportItem, ReportView, SignIn, StatusView, View } from '../types'
import { COMPACT, INK, ORDER, TITLES, status } from './tokens'
import { bar, braille, columnHeading, cut, displayWidth, fmtCell, fmtDate, fmtMoney, fmtNumber, heading, isDate, isMoney, pad, ratio, splitCells, toNumber } from './format'
import { ENDPOINT, note, splitSeries, tablePalette, valueColumn } from './series'
import type { Series } from './series'

type UI = ReturnType<EngineInterface['ui']['resolve']>

export type Entry = { id: string; v: View }
export type Go = (to: number | 'latest' | 'list') => void

const entryTitle = (v: View) => (v.kind === 'query' ? v.title || 'Query' : v.kind === 'brief' ? v.brief.title : TITLES[v.report.kind] ?? v.report.kind)
const entryKind = (v: View) => (v.kind === 'query' ? (v.endpoint === 'lake' ? 'lake' : 'metrics') : v.kind === 'brief' ? 'brief' : 'audit')
const hhmm = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function HistoryBar(ui: UI, at: number, total: number, following: boolean, go: Go) {
  const { Box, Text, Button } = ui
  return (
    <Box flexDirection="row" marginBottom={1}>
      <Box marginRight={2}><Button key="history:prev" plain hotkey="p" label="◀ prev" dimColor={at === 0} onPress={() => go(at - 1)} /></Box>
      <Box marginRight={2}><Text color={INK.text2} bold>{at + 1} / {total}</Text></Box>
      <Box marginRight={2}><Button key="history:next" plain hotkey="n" label="next ▶" dimColor={at === total - 1} onPress={() => go(at + 1)} /></Box>
      <Box marginRight={2}><Button key="history:latest" plain hotkey="l" label={following ? 'latest, following' : 'latest'} dimColor={following} onPress={() => go('latest')} /></Box>
      <Button key="history:list" plain hotkey="h" label="history" onPress={() => go('list')} />
    </Box>
  )
}

export function HistoryList(ui: UI, entries: Entry[], current: string | undefined, width: number, pick: (id: string) => void, close: () => void) {
  const { Box, Text, Button } = ui
  const newest = [...entries].reverse()
  return (
    <Box flexDirection="column">
      {Header(ui, 'History', 'Answers and reports', `${entries.length} in this session · newest first`)}
      {newest.map((x, i) => (
        <Box key={`history-row-${x.id}`} flexDirection="row">
          <Box width={2} flexShrink={0}><Text color={INK.accentHot}>{x.id === current ? '●' : ' '}</Text></Box>
          <Box width={9} flexShrink={0}><Text color={INK.muted}>{entryKind(x.v)}</Text></Box>
          <Box width={7} flexShrink={0}><Text color={INK.muted}>{hhmm(x.v.at)}</Text></Box>
          <Box flexShrink={1}>
            <Button key={`history:item:${x.id}`} plain hotkey={i < 9 ? String(i + 1) : undefined} label={cut(entryTitle(x.v), Math.max(10, width - 22))} onPress={() => pick(x.id)} />
          </Box>
        </Box>
      ))}
      <Box marginTop={1}><Button key="history:back" plain hotkey="h" label="back" onPress={close} /></Box>
    </Box>
  )
}

function Header({ Box, Text }: UI, kicker: string, title: string, note?: string) {
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text>
        <Text color={INK.accentHot} bold>◆ Quesma</Text>
        <Text color={INK.muted}>  {kicker}</Text>
      </Text>
      <Text color={INK.text1} bold>{title}</Text>
      {note ? <Text color={INK.muted}>{note}</Text> : null}
    </Box>
  )
}

function Figure({ Text }: UI, v: Cell, column: string) {
  const n = toNumber(v)
  if (n !== null && isMoney(column)) {
    return (
      <Text>
        <Text color={INK.eq}>eq$ </Text>
        <Text color={INK.text1} bold>{fmtMoney(n)}</Text>
      </Text>
    )
  }
  return <Text color={INK.text1} bold>{fmtCell(v, column)}</Text>
}

function Stat(ui: UI, v: QueryView) {
  const { Box, Text } = ui
  const row = v.rows[0] ?? []
  return (
    <Box flexDirection="row" flexWrap="wrap" columnGap={1} rowGap={0}>
      {v.columns.map((c, i) => (
        <Box key={`tile-${i}`} flexDirection="column" borderStyle="single" borderColor={INK.border} paddingX={1} minWidth={16}>
          <Text color={INK.muted}>{heading(c)}</Text>
          {Figure(ui, row[i] ?? null, c)}
        </Box>
      ))}
    </Box>
  )
}

function Bars(ui: UI, v: QueryView, width: number) {
  const { Box, Text } = ui
  const vi = valueColumn(v)
  const rows = [...v.rows].sort((a, b) => (toNumber(b[vi]) ?? -Infinity) - (toNumber(a[vi]) ?? -Infinity)).slice(0, 40)
  const max = Math.max(...rows.map(r => toNumber(r[vi]) ?? 0), 0)
  const labels = rows.map(r => fmtCell(r[0], v.columns[0]))
  const figures = rows.map(r => fmtCell(r[vi], v.columns[vi]))
  const lw = Math.max(Math.min(Math.max(...labels.map(displayWidth), 4), Math.floor(width * 0.35)), displayWidth(heading(v.columns[0])))
  const fw = Math.max(...figures.map(f => f.length), 1)
  const bw = Math.max(6, width - lw - fw - 3)
  return (
    <Box flexDirection="column">
      <Text color={INK.muted}>{pad(heading(v.columns[0]), lw)} {pad(columnHeading(v.columns[vi]), bw + fw + 1, true)}</Text>
      {rows.map((r, i) => (
        <Text key={`bar-${i}`}>
          <Text color={INK.text2}>{pad(labels[i], lw)} </Text>
          <Text color={INK.chart}>{bar(toNumber(r[vi]) ?? 0, max, bw).padEnd(bw)}</Text>
          <Text color={INK.text1}> {(figures[i] ?? '').padStart(fw)}</Text>
        </Text>
      ))}
      {v.rows.length > rows.length ? <Text color={INK.muted}>{v.rows.length - rows.length} more rows</Text> : null}
    </Box>
  )
}

function Legend({ Text }: UI, series: Series[]) {
  return (
    <Text>
      {series.map(s => (
        <Text key={`legend-${s.name}`}>
          <Text color={s.color}>■ </Text>
          <Text color={INK.text2}>{s.name}   </Text>
        </Text>
      ))}
    </Text>
  )
}

function Stacked(ui: UI, v: QueryView, width: number, byTime: boolean) {
  const { Box, Text } = ui
  const { keys, series, vi } = splitSeries(v)
  const totals = new Map(keys.map(k => [k, series.reduce((sum, s) => sum + (s.byKey.get(k) ?? 0), 0)]))
  const order = byTime ? keys : [...keys].sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0))
  const shown = order.slice(0, 40)
  const labels = shown.map(k => fmtCell(k, v.columns[0]))
  const money = isMoney(v.columns[vi])
  const max = Math.max(...shown.map(k => totals.get(k) ?? 0), 0)
  const shares = /pct|percent|share/i.test(v.columns[vi] ?? '') || shown.every(k => Math.abs((totals.get(k) ?? 0) - 100) < 1.5)
  const lead = (k: string) => {
    const top = [...series].sort((a, b) => (b.byKey.get(k) ?? 0) - (a.byKey.get(k) ?? 0))[0]
    const total = totals.get(k) ?? 0
    return top && total > 0 ? { color: top.color, text: `${Math.round(((top.byKey.get(k) ?? 0) / total) * 100)}% ${top.name}` } : { color: INK.muted, text: '' }
  }
  const figures = shown.map(k => (shares ? lead(k).text : money ? fmtMoney(totals.get(k) ?? 0) : fmtNumber(totals.get(k) ?? 0)))
  const lw = Math.min(Math.max(...labels.map(displayWidth), 4), Math.floor(width * 0.3))
  const unit = money && !shares ? columnHeading(v.columns[vi]) : ''
  const fw = Math.max(Math.min(Math.max(...figures.map(displayWidth), 1), shares ? 24 : 16), displayWidth(unit))
  const bw = Math.max(6, width - lw - fw - 3)
  return (
    <Box flexDirection="column">
      {Legend(ui, series)}
      <Text> </Text>
      {unit ? <Text color={INK.muted}>{''.padStart(lw + 1 + bw + 1)}{pad(unit, fw, true)}</Text> : null}
      {shown.map((k, i) => {
        const cells = splitCells(series.map(s => s.byKey.get(k) ?? 0), shares || max <= 0 ? bw : Math.round(((totals.get(k) ?? 0) / max) * bw))
        return (
          <Text key={`stack-${i}`}>
            <Text color={INK.text2}>{pad(labels[i], lw)} </Text>
            {series.map((s, si) => (cells[si] ? <Text key={`part-${si}`} backgroundColor={s.color} color={s.color}>{' '.repeat(cells[si] ?? 0)}</Text> : null))}
            <Text>{' '.repeat(Math.max(0, bw - cells.reduce((a, b) => a + b, 0)))} </Text>
            <Text color={shares ? lead(k).color : INK.text1}>{pad(figures[i], fw, !shares)}</Text>
          </Text>
        )
      })}
    </Box>
  )
}

function Line(ui: UI, v: QueryView, width: number) {
  const { Box, Text } = ui
  const { keys, series, vi } = splitSeries(v)
  const money = isMoney(v.columns[vi])
  const fmt = (n: number) => (money ? fmtMoney(n) : fmtNumber(n))
  const lines = series.map(s => keys.map(k => s.byKey.get(k) ?? 0))
  const all = lines.flat()
  const hi = Math.max(...all, 0)
  const lo = Math.min(...all, 0)
  const axis = Math.max(fmt(hi).length, fmt(lo).length, money ? 4 : 1) + 1
  const plotWidth = Math.max(10, width - axis - 2)
  const height = 8
  const grid = braille(lines, plotWidth, height, lo, hi)
  const colorOf = (s: number) => (series.length > 1 ? series[s]?.color ?? INK.chart : INK.chart)
  const first = keys[0] ?? ''
  const last = keys.at(-1) ?? ''
  const when = (k: string) => (isDate(k) ? fmtDate(k) : k)
  return (
    <Box flexDirection="column">
      {series.length > 1 ? Legend(ui, series) : null}
      {money ? <Text color={INK.muted}>{columnHeading(v.columns[vi])}</Text> : null}
      {grid.map((row, r) => {
        const runs: Array<{ color: string; text: string }> = []
        for (const cell of row) {
          const color = cell.series < 0 ? INK.grid : colorOf(cell.series)
          const prev = runs.at(-1)
          if (prev && prev.color === color) prev.text += cell.ch
          else runs.push({ color, text: cell.ch })
        }
        const label = r === 0 ? fmt(hi) : r === height - 1 ? fmt(lo) : ''
        return (
          <Text key={`line-${r}`}>
            <Text color={INK.muted}>{label.padStart(axis)} </Text>
            <Text color={INK.axis}>│</Text>
            {runs.map((run, ri) => <Text key={`run-${ri}`} color={run.color}>{run.text}</Text>)}
          </Text>
        )
      })}
      <Text color={INK.axis}>{''.padStart(axis + 1)}└{'─'.repeat(plotWidth)}</Text>
      <Text color={INK.muted}>{''.padStart(axis + 2)}{pad(when(first), Math.max(0, plotWidth - displayWidth(when(last))))}{when(last)}</Text>
    </Box>
  )
}

function Table(ui: UI, v: QueryView, width: number) {
  const { Box, Text } = ui
  const rows = v.rows.slice(0, 200)
  const numeric = v.columns.map((_, i) => rows.length > 0 && rows.every(r => r[i] === null || toNumber(r[i]) !== null))
  const cells = rows.map(r => r.map((c, i) => fmtCell(c, v.columns[i])))
  const valueAt = numeric.lastIndexOf(true)
  const meter = valueAt > 0 && rows.length > 1 ? 12 : 0
  const peak = Math.max(...rows.map(r => toNumber(r[valueAt]) ?? 0), 0)
  const palette = tablePalette(v.columns, rows, numeric)
  const natural = v.columns.map((c, i) => Math.max(columnHeading(c).length, ...cells.map(r => displayWidth(r[i] ?? ''))) + (i === valueAt ? meter : 0))
  const budget = width - (v.columns.length - 1) * 2
  const fixed = natural.reduce((sum, n, i) => sum + (numeric[i] ? n : 0), 0)
  const flexible = natural.reduce((sum, n, i) => sum + (numeric[i] ? 0 : n), 0)
  const floor = natural.map((n, i) => (numeric[i] ? n : Math.max(Math.min(n, 6), displayWidth(columnHeading(v.columns[i])))))
  const widths = [...natural]
  let over = fixed + flexible - budget
  while (over > 0) {
    let widest = -1
    for (let i = 0; i < widths.length; i++) {
      if (numeric[i] || (widths[i] ?? 0) <= (floor[i] ?? 0)) continue
      if (widest < 0 || (widths[i] ?? 0) > (widths[widest] ?? 0)) widest = i
    }
    if (widest < 0) break
    widths[widest] = (widths[widest] ?? 0) - 1
    over--
  }
  const w = (i: number) => widths[i] ?? 4
  const ink = (i: number, value: string) => palette[i]?.get(value) ?? (i === 0 || numeric[i] ? INK.text1 : INK.text2)
  return (
    <Box flexDirection="column">
      <Text color={INK.muted}>{v.columns.map((c, i) => pad(columnHeading(c), w(i), numeric[i])).join('  ')}</Text>
      <Text color={INK.grid}>{'─'.repeat(Math.min(width, widths.reduce((a, b) => a + b + 2, -2)))}</Text>
      {cells.map((r, ri) => (
        <Text key={`row-${ri}`}>
          {r.map((c, i) => {
            const gap = i < r.length - 1 ? '  ' : ''
            if (i === valueAt && meter) {
              const fill = bar(toNumber(rows[ri]?.[i] ?? null) ?? 0, peak, meter - 2)
              return (
                <Text key={`cell-${i}`}>
                  <Text color={INK.chart}>{fill}</Text>
                  <Text color={INK.grid}>{'·'.repeat(Math.max(0, meter - 2 - [...fill].length))}</Text>
                  <Text color={INK.text1}>{pad(c, w(i) - meter + 2, true)}{gap}</Text>
                </Text>
              )
            }
            return <Text key={`cell-${i}`} color={ink(i, String(rows[ri]?.[i] ?? ''))}>{pad(c, w(i), numeric[i])}{gap}</Text>
          })}
        </Text>
      ))}
      {v.rows.length > rows.length ? <Text color={INK.muted}>{v.rows.length - rows.length} more rows</Text> : null}
    </Box>
  )
}

export function MovedLine({ Text }: UI, v: QueryView) {
  return (
    <Text>
      <Text color={INK.accentHot}>◆ </Text>
      <Text color={INK.text2}>{v.title || 'Query'}</Text>
      <Text color={INK.muted}> · chart below the answer</Text>
    </Text>
  )
}

export function QueryPane(ui: UI, v: QueryView, width: number) {
  const { Box, Text } = ui
  const body = v.error
    ? <Text color={INK.bad}>{v.error}</Text>
    : v.rows.length === 0
      ? <Text color={INK.muted}>No rows.</Text>
      : v.graph === 'stat' ? Stat(ui, v)
        : v.graph === 'bar' ? Bars(ui, v, width)
          : v.graph === 'line' ? Line(ui, v, width)
            : v.graph === 'stacked_bar' ? Stacked(ui, v, width, false)
              : v.graph === 'time_stacked_bar' ? Stacked(ui, v, width, true)
                : Table(ui, v, width)
  return (
    <Box flexDirection="column">
      {Header(ui, ENDPOINT[v.endpoint], v.title || 'Query', v.error ? undefined : note(v.rows.length, v.ms))}
      {body}
    </Box>
  )
}

function Meter({ Text }: UI, detail: string | undefined, color: string) {
  const r = ratio(detail)
  if (!r || r.of === 0) return null
  const cells = 14
  const fill = Math.round((r.n / r.of) * cells)
  return (
    <Text>
      <Text color={color}>{'━'.repeat(fill)}</Text>
      <Text color={INK.grid}>{'━'.repeat(cells - fill)}</Text>
      <Text color={INK.text1}> {r.n} / {r.of}</Text>
    </Text>
  )
}

function Labeled({ Box, Text }: UI, label: string, text: string | undefined, color: string) {
  if (!text) return null
  return (
    <Box flexDirection="row">
      <Box width={10} flexShrink={0}><Text color={INK.muted}>{label}</Text></Box>
      <Box flexGrow={1} flexShrink={1}><Text color={color}>{text}</Text></Box>
    </Box>
  )
}

function Item(ui: UI, it: ReportItem, i: number) {
  const { Box, Text } = ui
  const st = status(it.status)
  const compact = COMPACT.has(it.status)
  const evidence = (it.evidence ?? []).join(' · ')
  return (
    <Box key={`item-${it.status}-${i}`} flexDirection="column" marginBottom={compact ? 0 : 1}>
      <Box flexDirection="row" justifyContent="space-between" columnGap={2}>
        <Box flexShrink={1}>
          <Text>
            <Text color={st.color}>{st.mark} </Text>
            <Text color={INK.text1} bold={!compact}>{it.rule ?? it.id ?? ''}</Text>
          </Text>
        </Box>
        <Box flexShrink={0}>{Meter(ui, it.detail, st.color)}</Box>
      </Box>
      <Box flexDirection="column" paddingLeft={2}>
        {it.id ? <Text color={INK.muted}>{it.id}</Text> : null}
        {compact
          ? <Text color={INK.muted}>{it.detail}</Text>
          : (
            <Box flexDirection="column">
              {Labeled(ui, 'Found', it.detail, INK.text2)}
              {Labeled(ui, it.status === 'skipped' ? 'Why' : 'Action', it.action, INK.text2)}
              {Labeled(ui, 'Change', it.change, INK.text1)}
              {Labeled(ui, 'Trade-off', it.tradeoff, INK.text2)}
              {Labeled(ui, 'Evidence', evidence, INK.muted)}
            </Box>
          )}
      </Box>
    </Box>
  )
}

const QUIET = new Set([...COMPACT, 'untestable'])

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'
const FIX: Record<string, string> = { hook: INK.signal, 'deny rule': INK.bad, rotate: INK.bad, 'ask rule': INK.warn, setting: INK.chart, instruction: INK.accentHot, script: INK.good, skill: INK.accentHot }
const fixColor = (fix: string) => FIX[fix.toLowerCase()] ?? INK.sage

function Section({ Text }: UI, label: string, width: number) {
  return (
    <Text>
      <Text color={INK.accentHot} bold>{label} </Text>
      <Text color={INK.grid}>{'─'.repeat(Math.max(4, Math.min(width, 96) - displayWidth(label) - 1))}</Text>
    </Text>
  )
}

function Action(ui: UI, a: BriefAction, n: number, refs: string[]) {
  const { Box, Text } = ui
  const cites = (a.evidence ?? []).map(t => refs.indexOf(t) + 1).filter(i => i > 0)
  const meta = [a.effort ? `Effort: ${a.effort}` : '', cites.length ? `Evidence: ${cites.map(i => `[${i}]`).join(' ')}` : ''].filter(Boolean).join(' · ')
  return (
    <Box key={`action-${n}`} flexDirection="column" marginBottom={1}>
      <Box flexDirection="row" justifyContent="space-between" columnGap={2}>
        <Box flexShrink={1}>
          <Text>
            <Text color={a.first ? INK.accentHot : INK.chart}>{CIRCLED[n] ?? `${n + 1}.`} </Text>
            <Text color={INK.text1} bold>{a.title}</Text>
          </Text>
        </Box>
        {a.fix ? <Box flexShrink={0}><Text color={fixColor(a.fix)}>{a.fix}</Text></Box> : null}
      </Box>
      <Box flexDirection="column" paddingLeft={2}>
        {a.why ? <Text color={INK.text2}>{a.why}</Text> : null}
        {meta ? <Text color={INK.muted}>{meta}</Text> : null}
      </Box>
    </Box>
  )
}

// open is the pane's: it turns each evidence chart into a Button with a digit hotkey.
export function BriefPane(ui: UI, v: BriefView, width: number, open?: (title: string) => void) {
  const { Box, Text, Button } = ui
  const b = v.brief
  const actions = b.actions ?? []
  const refs = [...new Set(actions.flatMap(a => a.evidence ?? []))]
  const first = actions.filter(a => a.first)
  const then = actions.filter(a => !a.first)
  const kicker = ['Brief', b.endpoint ? ENDPOINT[b.endpoint] : ''].filter(Boolean).join(' · ')
  return (
    <Box flexDirection="column">
      {Header(ui, kicker, b.title, b.scope)}
      {b.figures?.length
        ? (
          <Box flexDirection="row" flexWrap="wrap" marginBottom={1}>
            {b.figures.map((f, i) => (
              <Box key={`figure-${i}`} flexDirection="column" marginRight={4} marginBottom={1}>
                <Text color={INK.text1} bold>{f.value}</Text>
                <Text color={INK.text2}>{f.label}</Text>
                {f.note ? <Text color={INK.muted}>{f.note}</Text> : null}
              </Box>
            ))}
          </Box>
        )
        : null}
      {b.findings?.length
        ? (
          <Box flexDirection="column" marginBottom={1}>
            {Section(ui, 'Found', width)}
            {b.findings.map((f, i) => (
              <Box key={`finding-${i}`} flexDirection="row">
                <Box width={2} flexShrink={0}><Text color={INK.chart}>·</Text></Box>
                <Box flexShrink={1}><Text color={INK.text2}>{f}</Text></Box>
              </Box>
            ))}
          </Box>
        )
        : null}
      {first.length ? Section(ui, 'Do first', width) : null}
      {first.map(a => Action(ui, a, actions.indexOf(a), refs))}
      {then.length ? Section(ui, first.length ? 'Then' : 'Do', width) : null}
      {then.map(a => Action(ui, a, actions.indexOf(a), refs))}
      {refs.length
        ? (
          <Box flexDirection="column" marginBottom={1}>
            {Section(ui, 'Evidence', width)}
            {refs.map((t, i) => (
              <Box key={`ref-${i}`} flexDirection="row">
                <Box width={5} flexShrink={0}><Text color={INK.muted}>[{i + 1}]</Text></Box>
                <Box flexShrink={1}>
                  {open
                    ? <Button key={`brief:ref:${i}`} plain hotkey={i < 9 ? String(i + 1) : undefined} label={cut(t, Math.max(10, width - 8))} onPress={() => open(t)} />
                    : <Text color={INK.text2}>{t}</Text>}
                </Box>
              </Box>
            ))}
          </Box>
        )
        : null}
      {b.caveats?.length
        ? (
          <Box flexDirection="row">
            <Box width={10} flexShrink={0}><Text color={INK.warn}>Caveats</Text></Box>
            <Box flexShrink={1}><Text color={INK.muted}>{b.caveats.join(' · ')}</Text></Box>
          </Box>
        )
        : null}
    </Box>
  )
}

export function ReportPane(ui: UI, v: ReportView, width: number, inline = false) {
  const { Box, Text } = ui
  const r = v.report
  const all = ORDER.map(s => ({ s, items: r.items.filter(it => it.status === s) })).filter(g => g.items.length)
  const groups = inline ? all.filter(g => !QUIET.has(g.s)) : all
  const quiet = inline ? all.filter(g => QUIET.has(g.s)) : []
  const total = Math.max(1, r.items.length)
  const barWidth = Math.max(10, Math.min(width, 96))
  return (
    <Box flexDirection="column">
      {Header(ui, [TITLES[r.kind] ?? r.kind, r.repo].filter(Boolean).join(' · '), TITLES[r.kind] ?? r.kind, r.scope)}
      <Text>
        {all.map(g => (
          <Text key={`tally-${g.s}`}>
            <Text color={status(g.s).color} bold>{g.items.length} </Text>
            <Text color={INK.text2}>{status(g.s).label.toLowerCase()}   </Text>
          </Text>
        ))}
      </Text>
      <Text>
        {all.map(g => (
          <Text key={`share-${g.s}`} color={status(g.s).color}>{'█'.repeat(Math.max(1, Math.round((g.items.length / total) * barWidth)))}</Text>
        ))}
      </Text>
      {r.next
        ? (
          <Box marginTop={1} flexDirection="row">
            <Box width={10} flexShrink={0}><Text color={INK.accentHot} bold>Next</Text></Box>
            <Box flexShrink={1}><Text color={INK.text1}>{r.next}</Text></Box>
          </Box>
        )
        : null}
      {groups.map(g => (
        <Box key={`group-${g.s}`} flexDirection="column" marginTop={1}>
          <Text>
            <Text color={status(g.s).color} bold>{status(g.s).label}</Text>
            <Text color={INK.muted}>  {g.items.length}</Text>
          </Text>
          <Text color={INK.grid}>{'─'.repeat(Math.min(width, 96))}</Text>
          {g.items.map((it, i) => Item(ui, it, i))}
        </Box>
      ))}
      {quiet.length
        ? (
          <Text>
            {quiet.map(g => (
              <Text key={`quiet-${g.s}`}>
                <Text color={status(g.s).color}>{status(g.s).mark} {g.items.length} </Text>
                <Text color={INK.muted}>{status(g.s).label.toLowerCase()}   </Text>
              </Text>
            ))}
            <Text color={INK.muted}>listed in </Text>
            <Text color={INK.chart}>/quesma:pane</Text>
          </Text>
        )
        : null}
      <Text color={INK.muted}>{cut(v.path, width)}</Text>
    </Box>
  )
}

function Field({ Box, Text }: UI, label: string, children: RenderChildren) {
  return (
    <Box flexDirection="row">
      <Box width={11} flexShrink={0}><Text color={INK.muted}>{label}</Text></Box>
      <Box flexShrink={1}>{children}</Box>
    </Box>
  )
}

/** A day or more away is a date; closer than that, the time matters. */
export const validUntil = (iso?: string, hoursLeft?: number) =>
  !iso ? '?' : hoursLeft !== undefined && hoursLeft >= 24 ? iso.slice(0, 10) : `${iso.slice(11, 16)} UTC`
export const timeLeft = (hours: number) => (hours >= 48 ? `${Math.floor(hours / 24)}d` : `${hours.toFixed(1)}h`)

export function StatusBlock(ui: UI, s: StatusView, left?: number) {
  const { Box, Text } = ui
  const ok = s.connected && !s.expired
  return (
    <Box flexDirection="column">
      <Text>
        <Text color={INK.accentHot} bold>◆ Quesma  </Text>
        <Text color={ok ? INK.good : INK.bad} bold>{ok ? '● connected' : s.expired ? '● token expired' : '○ not connected'}</Text>
      </Text>
      {ok
        ? (
          <Box flexDirection="column" paddingLeft={2}>
            {Field(ui, 'org', <Text color={INK.text1}>{s.org ?? '?'}</Text>)}
            {Field(ui, 'dashboard', <Text color={INK.eq}>{s.origin ?? '?'}</Text>)}
            {Field(ui, 'token', (
              <Text>
                <Text color={INK.text1}>valid until {validUntil(s.expiresBy, left)} </Text>
                {left === undefined ? null : <Text color={left < 2 ? INK.warn : INK.good}>({timeLeft(left)} left)</Text>}
              </Text>
            ))}
            {Field(ui, 'lake', (
              <Text>
                <Text color={INK.text1} bold>{s.lakeTables ?? '?'}</Text>
                <Text color={INK.muted}> tables · DuckDB · </Text>
                <Text color={INK.good}>live</Text>
              </Text>
            ))}
            {Field(ui, 'metrics', (
              <Text>
                <Text color={INK.text1} bold>{s.metricsTables ?? '?'}</Text>
                <Text color={INK.muted}> tables · Postgres · as of the last pour</Text>
              </Text>
            ))}
          </Box>
        )
        : (
          <Box paddingLeft={2}>
            <Text>
              <Text color={INK.muted}>Run </Text>
              <Text color={INK.chart}>/quesma:login</Text>
              {s.error ? <Text color={INK.muted}>  {s.error}</Text> : null}
            </Text>
          </Box>
        )}
      {ok
        ? (
          <Box marginTop={1}>
            <Text>
              <Text color={INK.muted}>Ask with </Text>
              <Text color={INK.chart}>/quesma:ask</Text>
              <Text color={INK.muted}>, audit with </Text>
              <Text color={INK.chart}>/quesma:instruction-audit</Text>
              <Text color={INK.muted}> or </Text>
              <Text color={INK.chart}>/quesma:doc-audit</Text>
            </Text>
          </Box>
        )
        : null}
    </Box>
  )
}

export function SignInBlock(ui: UI, id: string, s: SignIn, copy: (press: UiPressArgument) => void) {
  const { Box, Text, Button, Link } = ui
  if (s.done) {
    return (
      <Text>
        <Text color={INK.accentHot}>◆ </Text>
        <Text color={INK.muted}>Signed in through the browser</Text>
      </Text>
    )
  }
  return (
    <Box flexDirection="column">
      <Text>
        <Text color={INK.accentHot} bold>◆ Quesma  </Text>
        <Text color={INK.text1} bold>sign in</Text>
      </Text>
      <Box flexDirection="column" paddingLeft={2}>
        <Text color={INK.text2}>{s.opened ? 'A browser window opened: press Connect Claude Code there.' : 'No browser opened by itself.'}</Text>
        <Text color={INK.muted}>Not the browser you are signed in with? Open or copy this link:</Text>
        <Box marginY={1}><Text color={INK.chart}><Link href={s.url} /></Text></Box>
        <Box flexDirection="row">
          <Box marginRight={3}><Button key={`signin:copy:${id}`} plain hotkey="c" label="copy link" onPress={copy} /></Box>
          {s.until ? <Text color={INK.muted}>waiting until {hhmm(s.until)}</Text> : null}
        </Box>
      </Box>
    </Box>
  )
}
