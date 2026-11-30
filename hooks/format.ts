import type { Cell } from '../types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/

export const isMoney = (column = '') => /cost|usd|spend/i.test(column)

export const heading = (column = '') => {
  const words = column.replace(/_usd$/i, '').replace(/_/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export const columnHeading = (column = '') => (isMoney(column) ? `${heading(column)} eq$` : heading(column))

export const toNumber = (v: Cell | undefined): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v)
  return null
}

const group = (n: number) => {
  const [whole = '', frac] = Math.abs(n).toString().split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (n < 0 ? '-' : '') + grouped + (frac ? '.' + frac : '')
}

export const fmtNumber = (n: number) => {
  const a = Math.abs(n)
  if (a >= 10_000_000) return (n / 1_000_000).toFixed(a >= 100_000_000 ? 0 : 1) + 'M'
  if (a >= 100) return group(Math.round(n))
  if (Number.isInteger(n)) return group(n)
  return group(Number(n.toFixed(a >= 10 ? 1 : 2)))
}

export const fmtMoney = (n: number) => (Math.abs(n) < 1 && n !== 0 ? '< 1' : group(Math.round(n)))

export const fmtDate = (s = '') => {
  const m = DATE.exec(s)
  if (!m) return s
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  const day = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
  return m[4] ? `${day}, ${m[4]}:${m[5]}` : `${day} (${DAYS[d.getUTCDay()]})`
}

export const isDate = (v: Cell | undefined) => typeof v === 'string' && DATE.test(v)

const charClass = (ranges: Array<[number, number]>) =>
  ranges.map(([from, to]) => `\\u{${from.toString(16)}}-\\u{${to.toString(16)}}`).join('')

const INVISIBLE = new RegExp(`[${charClass([
  [0x0, 0x1f], [0x7f, 0x9f], [0xad, 0xad], [0x200b, 0x200f], [0x2028, 0x202e],
  [0x2060, 0x206f], [0xfe00, 0xfe0f], [0xfeff, 0xfeff],
])}]`, 'gu')

const WIDE = new RegExp(`[${charClass([
  [0x1100, 0x115f], [0x2e80, 0xa4cf], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe30, 0xfe4f],
  [0xff00, 0xff60], [0xffe0, 0xffe6], [0x1f300, 0x1faff], [0x20000, 0x3fffd],
])}]`, 'u')

export const clean = (s: string) => s.replace(INVISIBLE, '')

const cellWidth = (ch: string) => (WIDE.test(ch) ? 2 : 1)

export const displayWidth = (s: string) => [...s].reduce((n, ch) => n + cellWidth(ch), 0)

export const fmtCell = (v: Cell | undefined, column = '') => {
  if (v === null || v === undefined) return ''
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  const n = toNumber(v)
  if (n !== null) return isMoney(column) ? fmtMoney(n) : fmtNumber(n)
  if (isDate(v)) return fmtDate(String(v))
  return clean(String(v))
}

export const cut = (s: string, width: number) => {
  if (displayWidth(s) <= width) return s
  let out = ''
  let used = 0
  for (const ch of s) {
    const w = cellWidth(ch)
    if (used + w > Math.max(1, width - 1)) break
    out += ch
    used += w
  }
  return out + '…'
}

export const pad = (s = '', width: number, right = false) => {
  const c = cut(s, width)
  const fill = ' '.repeat(Math.max(0, width - displayWidth(c)))
  return right ? fill + c : c + fill
}

const EIGHTHS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉']

export const bar = (value: number, max: number, width: number) => {
  if (max <= 0 || value <= 0) return ''
  const cells = (value / max) * width
  const whole = Math.floor(cells)
  const part = EIGHTHS[Math.round((cells - whole) * 8)] ?? ''
  return '█'.repeat(whole) + (whole === 0 && !part ? '▏' : part)
}

const LEVELS = ' ▁▂▃▄▅▆▇█'

export const columnChart = (values: number[], height: number) => {
  const max = Math.max(...values, 0)
  const rows: string[] = []
  for (let r = height - 1; r >= 0; r--) {
    rows.push(
      values
        .map(v => {
          const filled = max > 0 ? (v / max) * height - r : 0
          return filled >= 1 ? '█' : filled > 0 ? LEVELS[Math.max(1, Math.round(filled * 8))] ?? '█' : ' '
        })
        .join(''),
    )
  }
  return rows
}

export const splitCells = (parts: number[], cells: number) => {
  const total = parts.reduce((a, b) => a + Math.max(0, b), 0)
  if (total <= 0 || cells <= 0) return parts.map(() => 0)
  const exact = parts.map(p => (Math.max(0, p) / total) * cells)
  const out = exact.map(Math.floor)
  let left = cells - out.reduce((a, b) => a + b, 0)
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0])
  for (const [, i] of order) {
    if (left <= 0) break
    out[i] = (out[i] ?? 0) + 1
    left--
  }
  return out
}

const DOT = [[0x01, 0x08], [0x02, 0x10], [0x04, 0x20], [0x40, 0x80]] as const

export type BrailleCell = { ch: string; series: number }

export const braille = (lines: number[][], width: number, height: number, lo: number, hi: number): BrailleCell[][] => {
  const dotsX = width * 2
  const dotsY = height * 4
  const bits = Array.from({ length: height }, () => Array.from({ length: width }, () => 0))
  const owner = Array.from({ length: height }, () => Array.from({ length: width }, () => -1))
  const span = hi - lo || 1
  const plot = (x: number, y: number, s: number) => {
    if (x < 0 || y < 0 || x >= dotsX || y >= dotsY) return
    const row = bits[Math.floor(y / 4)]
    const own = owner[Math.floor(y / 4)]
    if (!row || !own) return
    const cx = Math.floor(x / 2)
    row[cx] = (row[cx] ?? 0) | (DOT[y % 4]?.[x % 2] ?? 0)
    own[cx] = s
  }
  lines.forEach((values, s) => {
    const n = values.length
    const pts = values.map((v, i) => [
      n === 1 ? Math.floor(dotsX / 2) : Math.round((i / (n - 1)) * (dotsX - 1)),
      Math.round((1 - (v - lo) / span) * (dotsY - 1)),
    ] as const)
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i] ?? [0, 0]
      const [x1, y1] = pts[i + 1] ?? [x0, y0]
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)
      for (let t = 0; t <= steps; t++) plot(Math.round(x0 + ((x1 - x0) * t) / steps), Math.round(y0 + ((y1 - y0) * t) / steps), s)
    }
  })
  return bits.map((row, r) => row.map((b, c) => ({ ch: String.fromCharCode(0x2800 + b), series: owner[r]?.[c] ?? -1 })))
}

export const ratio = (detail?: string) => {
  const m = /(\d+) of (\d+)/.exec(detail ?? '')
  return m ? { n: Number(m[1]), of: Number(m[2]) } : null
}
