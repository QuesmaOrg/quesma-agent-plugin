import type { Cell } from '../types'
import { heading, toNumber } from './format.ts'
import { CATEGORY, INK, providerColor } from './tokens.ts'

type Rows = { columns: string[]; rows: Cell[][] }

export type Series = { name: string; color: string; byKey: Map<string, number>; total: number }

export const ENDPOINT = { lake: 'Lake · DuckDB · live', metrics: 'Metrics · Postgres · last pour' }

export const note = (rows: number, ms?: number) =>
  `${rows} ${rows === 1 ? 'row' : 'rows'}${ms ? ` · ${ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`}` : ''}`

export const valueColumn = (v: Rows) => {
  for (let i = v.columns.length - 1; i > 0; i--) if (v.rows.some(r => toNumber(r[i]) !== null)) return i
  return v.columns.length - 1
}

export const splitSeries = (v: Rows) => {
  const vi = valueColumn(v)
  const keys: string[] = []
  const series = new Map<string, Series>()
  for (const r of v.rows) {
    const key = String(r[0])
    if (!keys.includes(key)) keys.push(key)
    const name = v.columns.length >= 3 ? String(r[1] ?? '(none)') : heading(v.columns[vi])
    const s = series.get(name) ?? { name, color: '', byKey: new Map(), total: 0 }
    const n = toNumber(r[vi]) ?? 0
    s.byKey.set(key, (s.byKey.get(key) ?? 0) + n)
    s.total += n
    series.set(name, s)
  }
  const ranked = [...series.values()].sort((a, b) => b.total - a.total)
  const top = ranked.slice(0, 7)
  const rest = ranked.slice(7)
  if (rest.length) {
    const other: Series = { name: 'Other', color: INK.axis, byKey: new Map(), total: 0 }
    for (const s of rest) for (const [k, n] of s.byKey) other.byKey.set(k, (other.byKey.get(k) ?? 0) + n), (other.total += n)
    top.push(other)
  }
  top.forEach((s, i) => (s.color ||= CATEGORY[i % CATEGORY.length] ?? INK.chart))
  return { keys, series: top, vi }
}

export const tablePalette = (columns: string[], rows: Cell[][], numeric: boolean[]) =>
  columns.map((c, i) => {
    if (i === 0 || numeric[i]) return null
    const values = [...new Set(rows.map(r => String(r[i] ?? '')))]
    if (/agent|provider|model/i.test(c) || values.every(x => providerColor(x))) {
      return new Map(values.map((x, n) => [x, providerColor(x) ?? CATEGORY[n % CATEGORY.length] ?? INK.text2]))
    }
    return values.length <= 8 && values.length < rows.length ? new Map(values.map((x, n) => [x, CATEGORY[n % CATEGORY.length] ?? INK.text2])) : null
  })
