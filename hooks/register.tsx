import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, UiPressArgument } from 'claude-code'

import type { Brief, BriefView, Cell, QueryView, Report, ReportView, SignIn, StatusView, View } from '../types'
import { TITLES } from './tokens'
import { BriefPane, HistoryBar, HistoryList, MovedLine, QueryPane, ReportPane, SignInBlock, StatusBlock } from './views'
import type { Entry, Go } from './views'

const PANE = 'quesma'
const TITLE = 'Quesma'
const view = atom({ plugin: 'quesma', key: 'view' } as const, null as View | null)
const calls = atom({ plugin: 'quesma', key: 'calls' } as const, {} as Record<string, QueryView>)
const reports = atom({ plugin: 'quesma', key: 'reports' } as const, {} as Record<string, ReportView | BriefView>)
// The entry the pane holds while the person browses back; null follows the newest.
const pinned = atom({ plugin: 'quesma', key: 'pinned' } as const, null as string | null)
const listing = atom({ plugin: 'quesma', key: 'listing' } as const, false)
const statusAsked = atom({ plugin: 'quesma', key: 'statusAsked' } as const, false)
const pendingStatus = atom({ plugin: 'quesma', key: 'pendingStatus' } as const, null as StatusView | null)
const statuses = atom({ plugin: 'quesma', key: 'statuses' } as const, {} as Record<string, StatusView>)
const moved = atom({ plugin: 'quesma', key: 'moved' } as const, {} as Record<string, string>)
const signIns = atom({ plugin: 'quesma', key: 'signIns' } as const, {} as Record<string, SignIn>)
const SQL_HEADING = /^#{1,4}\s*SQL\s*·\s*(.+?)\s*$/m
const sameTitle = (a = '', b = '') => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase()

const answeredBy = (text: string, all: Record<string, QueryView>) => {
  const title = SQL_HEADING.exec(text)?.[1]
  if (!title) return undefined
  return Object.entries(all).reverse().find(([, v]) => sameTitle(v.title, title))?.[0]
}
const LAKE = 'mcp__plugin_quesma_quesma__lake_query'
const METRICS = 'mcp__plugin_quesma_quesma__metrics_query'
const STATUS = 'mcp__plugin_quesma_quesma__status'
const BRIEFING = 'mcp__plugin_quesma_quesma__briefing'
const QUERIES = [[LAKE, 'lake'], [METRICS, 'metrics']] as const
const LOGIN_START = 'mcp__plugin_quesma_quesma__login_start'
const LOGIN_WAIT = 'mcp__plugin_quesma_quesma__login_wait'
const LINK_DRAWN = 'The quesma plugin drew the sign-in link under this call, with a key to copy it. Do not write the link or the sign-in lines; call login_wait.'
const DRAWN = 'The quesma plugin drew the status block under these calls in color. Do not write the block; answer with the closing line only.'

const hoursLeft = (iso?: string) => (iso ? (Date.parse(iso) - Date.now()) / 3_600_000 : undefined)

const parseStatus = (text: string): StatusView => {
  try {
    const s = JSON.parse(text) as { connected?: boolean; expired?: boolean; origin?: string; expires_by?: string }
    return { connected: !!s.connected, expired: !!s.expired, origin: s.origin, expiresBy: s.expires_by }
  } catch {
    return { connected: false, expired: false, error: text.slice(0, 300) }
  }
}

const withBriefing = (base: StatusView, b: string): StatusView => {
  const split = b.indexOf('## The metrics')
  const lake = split > 0 ? b.slice(0, split) : b
  const metrics = split > 0 ? b.slice(split) : ''
  return {
    ...base,
    org: /^# Coding agent data for ([\w-]+)/m.exec(b)?.[1],
    lakeTables: (lake.match(/^#### `/gm) ?? []).length,
    metricsTables: (metrics.match(/^#### dashboard_current_/gm) ?? []).length,
  }
}

async function keepStatus($: EngineInterface, id: string | undefined, s: StatusView) {
  if (id) await update($, statuses, all => Object.fromEntries([...Object.entries(all), [id, s]].slice(-10)))
  await update($, statusAsked, () => false)
  await update($, pendingStatus, () => null)
}

const parseSignIn = (text: string): SignIn | null => {
  try {
    const s = JSON.parse(text) as { url?: string; browser_opened?: boolean; waits_until?: string }
    return typeof s.url === 'string' ? { url: s.url, opened: s.browser_opened !== false, until: s.waits_until } : null
  } catch {
    return null
  }
}

const DRAWN_TOOLS: string[] = [LAKE, METRICS, STATUS, BRIEFING, LOGIN_START]

const copyLink = ($: EngineInterface, url: string) => (press: UiPressArgument) =>
  void $.ui.copy({ text: url, surface: press.surface })
    .then(r => $.ui.toast(r.isCopied ? 'Sign-in link copied' : 'Could not copy the link: select it instead'))

// Either separator: on Windows the Write tool names the file with backslashes.
const REPORT_PATH = /[\\/]quesma[\\/][\w-]+\.json$/

type QueryArgs = { sql?: string; title?: string; graph_type?: string }

const parseResult = (text: string) => {
  const end = text.lastIndexOf('}')
  const start = text.indexOf('{')
  if (start < 0 || end < start) return null
  try {
    return JSON.parse(text.slice(start, end + 1)) as { columns?: string[]; rows?: Cell[][]; elapsed_ms?: number; error?: string }
  } catch {
    return null
  }
}

const parseBrief = (content: string): Brief | null => {
  try {
    const b = JSON.parse(content) as Brief
    return b && b.kind === 'brief' && typeof b.title === 'string' ? b : null
  } catch {
    return null
  }
}

const parseReport = (content: string): Report | null => {
  try {
    const r = JSON.parse(content) as Report
    return r && typeof r.kind === 'string' && r.kind in TITLES && Array.isArray(r.items) ? r : null
  } catch {
    return null
  }
}

function queryView(endpoint: QueryView['endpoint'], e: QueryArgs, ran: { text?: string; isError?: boolean }): QueryView {
  const parsed = parseResult(ran.text ?? '')
  return {
    kind: 'query',
    endpoint,
    title: e.title ?? '',
    graph: e.graph_type ?? 'table',
    columns: parsed?.columns ?? [],
    rows: parsed?.rows ?? [],
    ms: parsed?.elapsed_ms,
    error: ran.isError || !parsed?.columns ? (parsed?.error ?? (ran.text ?? 'The query failed.').slice(0, 600)) : undefined,
    at: new Date().toISOString(),
  }
}

const show = async ($: EngineInterface, next: View) => {
  await update($, view, () => next)
  await $.ui.open({ id: PANE, title: TITLE })
}

const history = async ($: EngineInterface): Promise<Entry[]> =>
  [...Object.entries(await read($, calls)), ...Object.entries(await read($, reports))]
    .map(([id, v]) => ({ id, v }) as Entry)
    .sort((a, b) => a.v.at.localeCompare(b.v.at))

async function goTo($: EngineInterface, list: Entry[], to: number | 'latest') {
  await update($, listing, () => false)
  const id = to === 'latest' || to >= list.length - 1 ? null : list[Math.max(0, to)]?.id ?? null
  await update($, pinned, () => id)
}

const inlineWidth = (columns = 100) => Math.min(110, Math.max(40, columns - 6))

async function keepCall($: EngineInterface, id: string | undefined, v: QueryView) {
  if (!id) return
  await update($, calls, all => Object.fromEntries([...Object.entries(all), [id, v]].slice(-40)))
}

export const register: Register = on => {
  on('command.run', { command: 'quesma:status' }, async ($, e, next) => {
    await update($, statusAsked, () => true)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: STATUS }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || !(await read($, statusAsked))) return ran
    const s = parseStatus(ran.text ?? '')
    if (s.connected && !s.expired) {
      await update($, pendingStatus, () => s)
      return ran
    }
    await keepStatus($, e.tool_use_id, s)
    return { ...ran, context: [...(ran.context ?? []), DRAWN] }
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: BRIEFING }, async ($, e, next) => {
    const ran = await next(e)
    const base = await read($, pendingStatus)
    if (ran.deny !== undefined || ran.isError || !base || !(await read($, statusAsked))) return ran
    await keepStatus($, e.tool_use_id, withBriefing(base, ran.text ?? ''))
    return { ...ran, context: [...(ran.context ?? []), DRAWN] }
  }).catch(($, e, next) => next(e))

  for (const tool of [STATUS, BRIEFING]) {
    on('ui.render', { component: 'ToolResult', props: { tool } }, async ($, e, next) => {
      const s = e.props.isExpanded ? undefined : (await read($, statuses))[e.props.tool_use_id]
      return s ? StatusBlock($.ui.resolve(e), s, hoursLeft(s.expiresBy)) : next(e)
    })
  }

  on('tool.call', { tool: LOGIN_START }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError || !e.tool_use_id) return ran
    const s = parseSignIn(ran.text ?? '')
    if (!s) return ran
    await update($, signIns, all => Object.fromEntries([...Object.entries(all), [e.tool_use_id, s]].slice(-5)))
    return { ...ran, context: [...(ran.context ?? []), LINK_DRAWN] }
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: LOGIN_WAIT }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError) return ran
    await update($, signIns, all => Object.fromEntries(Object.entries(all).map(([id, s]) => [id, { ...s, done: true }])))
    return ran
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'ToolResult', props: { tool: LOGIN_START } }, async ($, e, next) => {
    const id = e.props.tool_use_id
    const s = e.props.isExpanded ? undefined : (await read($, signIns))[id]
    if (!s) return next(e)
    return SignInBlock($.ui.resolve(e), id, s, copyLink($, s.url))
  })

  on('command.run', { command: 'quesma:pane' }, async ($, e) => {
    const arg = (e.args ?? '').trim().toLowerCase()
    const list = await history($)
    const n = Number(arg)
    let said = ''
    if (arg === 'list' || arg === 'history') {
      await update($, listing, () => true)
      said = ` History: ${list.length} answers and reports, newest first.`
    } else if (arg === 'latest') {
      await goTo($, list, 'latest')
    } else if (Number.isInteger(n) && n >= 1) {
      if (n > list.length) said = ` There are ${list.length} answers and reports; ${n} is out of range.`
      else {
        const x = list[list.length - n]
        await goTo($, list, list.length - n)
        said = ` Showing ${list.length - n + 1} of ${list.length}: ${x.v.kind === 'query' ? x.v.title || 'query' : x.v.kind === 'brief' ? x.v.brief.title : 'audit report'}.`
      }
    } else if (arg) {
      said = ' Use a number (1 is the newest), list or latest.'
    }
    const placed = await $.ui.open({ id: PANE, title: TITLE, ...(arg === 'list' || arg === 'history' ? { focus: true } : {}) })
    const current = await read($, view)
    return { text: (current ? 'Quesma pane opened.' : 'Quesma pane opened. It fills on the next query or audit.') + said + (placed.isPlaced ? '' : ' The terminal is too narrow to place it.') }
  })

  for (const [tool, endpoint] of QUERIES) {
    on('tool.call', { tool }, async ($, e, next) => {
      const ran = await next(e)
      if (ran.deny !== undefined) return ran
      const v = queryView(endpoint, e as unknown as QueryArgs, ran)
      await keepCall($, e.tool_use_id, v)
      await show($, v)
      return ran
    }).catch(($, e, next) => next(e))
  }

  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    const own = e.props.calls.filter(c => DRAWN_TOOLS.includes(c.tool) && !c.isRunning && !c.isErrored && c.tool_use_id)
    if (e.props.isExpanded || own.length === 0) return next(e)
    const charts = await read($, calls)
    const blocks = await read($, statuses)
    const links = await read($, signIns)
    const away = await read($, moved)
    const ui = $.ui.resolve(e)
    const width = inlineWidth(e.viewport?.columns)
    const drawn = own.flatMap(c => {
      const id = c.tool_use_id ?? ''
      const chart = charts[id]
      if (chart) return [away[id] ? MovedLine(ui, chart) : QueryPane(ui, chart, width - 2)]
      const block = blocks[id]
      if (block) return [StatusBlock(ui, block, hoursLeft(block.expiresBy))]
      const link = links[id]
      return link ? [SignInBlock(ui, id, link, copyLink($, link.url))] : []
    })
    if (drawn.length === 0) return next(e)
    const { Box } = ui
    const line = await next(e)
    return (
      <Box flexDirection="column">
        {line}
        {drawn.map((tree, i) => (
          <Box key={`drawn-${i}`} flexDirection="column" marginTop={1} paddingLeft={2}>
            {tree}
          </Box>
        ))}
      </Box>
    )
  })

  for (const [tool] of QUERIES) {
    on('ui.render', { component: 'ToolResult', props: { tool } }, async ($, e, next) => {
      const v = e.props.isExpanded || e.props.isErrored ? undefined : (await read($, calls))[e.props.tool_use_id]
      if (!v) return next(e)
      const ui = $.ui.resolve(e)
      return (await read($, moved))[e.props.tool_use_id] ? MovedLine(ui, v) : QueryPane(ui, v, inlineWidth(e.viewport?.columns))
    })
  }

  on('turn.complete', async ($, e, next) => {
    const ended = await next(e)
    if (e.agentId || e.isAborted || !e.answer) return ended
    const id = answeredBy(e.answer, await read($, calls))
    if (id) await update($, moved, all => Object.fromEntries([...Object.entries(all), [id, e.turnId]].slice(-40)))
    return ended
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.props.isSummary || !SQL_HEADING.test(e.props.text)) return next(e)
    const all = await read($, calls)
    const id = answeredBy(e.props.text, all)
    const v = id ? all[id] : undefined
    if (!id || !v || !(await read($, moved))[id]) return next(e)
    const ui = $.ui.resolve(e)
    const { Box } = ui
    const reply = await next(e)
    return (
      <Box flexDirection="column">
        {reply}
        <Box flexDirection="column" marginTop={1} paddingLeft={2}>
          {QueryPane(ui, v, inlineWidth(e.viewport?.columns) - 2)}
        </Box>
      </Box>
    )
  })

  on('tool.call', { tool: 'Write' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError || !REPORT_PATH.test(e.file_path)) return ran
    const brief = parseBrief(e.content)
    const report = brief ? null : parseReport(e.content)
    if (!brief && !report) return ran
    const at = new Date().toISOString()
    const v: ReportView | BriefView = brief ? { kind: 'brief', path: e.file_path, brief, at } : { kind: 'report', path: e.file_path, report: report!, at }
    const id = e.tool_use_id
    if (id) await update($, reports, all => Object.fromEntries([...Object.entries(all), [id, v]].slice(-20)))
    await show($, v)
    return ran
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'ToolResult', props: { tool: 'Write' } }, async ($, e, next) => {
    const v = e.props.isExpanded || e.props.isErrored ? undefined : (await read($, reports))[e.props.tool_use_id]
    if (!v) return next(e)
    const ui = $.ui.resolve(e)
    return v.kind === 'brief' ? BriefPane(ui, v, inlineWidth(e.viewport?.columns)) : ReportPane(ui, v, inlineWidth(e.viewport?.columns), true)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const latest = await read($, view)
    const list = await history($)
    const width = Math.max(30, e.props.bodyColumns - 1)
    if (!latest && list.length === 0) return <Text color="#a7a198">Quesma: query results and audit reports show here.</Text>
    const pin = await read($, pinned)
    const pinnedAt = pin ? list.findIndex(x => x.id === pin) : -1
    const at = pinnedAt >= 0 ? pinnedAt : list.length - 1
    const v = pinnedAt >= 0 ? list[pinnedAt].v : latest ?? list[at].v
    if (await read($, listing)) {
      return HistoryList(ui, list, list[at]?.id, width,
        id => void goTo($, list, list.findIndex(x => x.id === id)),
        () => void update($, listing, () => false))
    }
    // A brief's evidence opens the newest chart of that title, held as a step back in the history.
    const open = (title: string) => {
      const i = list.map(x => x.v).findLastIndex(x => x.kind === 'query' && sameTitle(x.title, title))
      if (i >= 0) void goTo($, list, i)
    }
    const body = v.kind === 'query' ? QueryPane(ui, v, width) : v.kind === 'brief' ? BriefPane(ui, v, width, open) : ReportPane(ui, v, width)
    if (list.length < 2) return body
    const go: Go = to => void (to === 'list' ? update($, listing, () => true) : goTo($, list, to === 'latest' ? to : Math.max(0, to)))
    return (
      <Box flexDirection="column">
        {HistoryBar(ui, at, list.length, pinnedAt < 0, go)}
        {body}
      </Box>
    )
  })
}
