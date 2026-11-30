import { expect, test } from 'claude-code/testing'

import { timeLeft, validUntil } from '../hooks/views'

const PANE = {
  plugin: 'quesma',
  component: 'Pane',
  requestId: 'quesma',
  surface: 'terminal',
  props: {
    title: 'Quesma',
    isFocused: false,
    bodyColumns: 100,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 60 },
    view: {},
  },
} as const

const STAT = JSON.stringify({ columns: ['sessions', 'cost_usd'], rows: [[264, 4210.4]], row_count: 1, elapsed_ms: 1200 })
const BARS = JSON.stringify({ columns: ['person', 'cost_usd'], rows: [['ana', 120], ['bo', 900]], row_count: 2, elapsed_ms: 80 })

const REPORT = {
  kind: 'instruction-audit',
  repo: 'acme-app',
  scope: '112 rules · 264 team sessions',
  next: 'Apply proposal 2.',
  items: [
    { status: 'skipped', id: 'web/AGENTS.md:29', rule: 'Run the screenshot check on UI work', detail: 'ran in 2 of 28 team UI sessions', evidence: ['1c6a9926'], action: 'other screenshots stood in' },
    { status: 'proposal', id: 'AGENTS.md:24', rule: '3. Reword the make setup line', change: 'At the first read under repos/, run make setup.', tradeoff: 'a fetch per session' },
    { status: 'followed', id: 'AGENTS.md:50', rule: 'make check is the commit gate', detail: 'ran in 56 of 67 sessions' },
  ],
}

const engine = (on: Parameters<Parameters<typeof test>[1]>[1]) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
}

test('a metrics stat result draws as tiles with the eq$ marker', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {}, text: STAT + '\n\nSaved for charting: /tmp/x.json' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', sql: 'SELECT 1', title: 'What this data covers', graph_type: 'stat' } as never)

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ type: 'Text', text: /What this data covers/ }))?.text).toBe('What this data covers')
  expect(await ui.find({ type: 'Text', text: /^Cost$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^4,210$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^264$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^eq\$ $/ })).toBeTruthy()
  await ui.unmount()
})

test('a narrow table keeps every figure whole, cuts names, and puts the unit in the heading', async ($, on) => {
  engine(on)
  const wide = JSON.stringify({
    columns: ['session', 'person', 'calls', 'cost_usd'],
    rows: [['Port the billing exporter to the per-organization lake', 'Ana (build box)', 52340, 5812.4], ['Fix flaky ingest retries', 'Ana', 21507, 1930.6]],
  })
  on('tool.call', () => ({ result: {}, text: wide }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', sql: 'SELECT 1', title: 'Top sessions', graph_type: 'table' } as never)

  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 60 } })
  expect(await ui.find({ type: 'Text', text: /Cost eq\$$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^ *52,340  $/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^ *5,812$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Port the.*…  $/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^█{8,}/ })).toBeTruthy()
  await ui.unmount()
})

test('a table colors agents by provider and draws a meter on its figure column', async ($, on) => {
  engine(on)
  const t = JSON.stringify({ columns: ['session', 'agent', 'cost_usd'], rows: [['a', 'claude-code', 100], ['b', 'codex', 50]] })
  on('tool.call', () => ({ result: {}, text: t }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', sql: 'SELECT 1', title: 'Cost by session', graph_type: 'table' } as never)

  const ui = await $.ui.mount(PANE)
  const claude = await ui.find({ type: 'Text', text: /^claude-code/ })
  const codex = await ui.find({ type: 'Text', text: /^codex/ })
  expect((claude as { props?: { color?: string } })?.props?.color).toBe('#e8734f')
  expect((codex as { props?: { color?: string } })?.props?.color).toBe('#10b995')
  expect(await ui.find({ type: 'Text', text: /^█{5}$/ })).toBeTruthy()
  await ui.unmount()
})

test('invisible and wide characters do not shift a table row', async ($, on) => {
  engine(on)
  const t = JSON.stringify({ columns: ['session', 'cost_usd'], rows: [['Prototype a recompilable C decomp﻿', 589], ['日本語 session', 435], ['plain', 100]] })
  on('tool.call', () => ({ result: {}, text: t }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', sql: 'SELECT 1', title: 'Widths', graph_type: 'table' } as never)

  const ui = await $.ui.mount(PANE)
  const bom = await ui.find({ type: 'Text', text: /^Prototype/ })
  const wide = await ui.find({ type: 'Text', text: /^日本語/ })
  const plain = await ui.find({ type: 'Text', text: /^plain/ })
  expect(bom?.text.includes('﻿')).toBe(false)
  const cells = (s?: string) => [...(s ?? '')].reduce((n, ch) => n + (/[　-鿿]/.test(ch) ? 2 : 1), 0)
  expect(cells(bom?.text)).toBe(cells(plain?.text))
  expect(cells(wide?.text)).toBe(cells(plain?.text))
  await ui.unmount()
})

const SHARES = JSON.stringify({
  columns: ['person', 'work_type', 'share_pct'],
  rows: [
    ['Ana', 'feature', '53.7'], ['Ana', 'other', '21.3'], ['Ana', 'docs', '25.0'],
    ['Ben', 'docs', '38.1'], ['Ben', 'investigation', '28.7'], ['Ben', 'feature', '11.1'], ['Ben', 'other', '22.1'],
    ['Chloe', 'investigation', '50.5'], ['Chloe', 'bug fix', '36.8'], ['Chloe', 'feature', '8.1'], ['Chloe', 'other', '4.6'],
  ],
})

test('a share chart fills every row to the same width, as colored spaces, led by its largest part', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {}, text: SHARES }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', sql: 'SELECT 1', title: 'Focus', graph_type: 'stacked_bar' } as never)

  const ui = await $.ui.mount(PANE)
  const widths: number[] = []
  for (const name of ['Ana', 'Ben', 'Chloe']) {
    const row = await ui.find({ type: 'Text', text: new RegExp(`^${name} `) })
    expect(row?.text.includes('█')).toBe(false)
    expect(/ 100$/.test(row?.text ?? '')).toBe(false)
    widths.push([...(row?.text ?? '')].length)
  }
  expect(new Set(widths).size).toBe(1)
  expect(await ui.find({ type: 'Text', text: /^54% feature *$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^51% investigation *$/ })).toBeTruthy()
  await ui.unmount()
})

test('a stacked amount chart keeps its unit heading whole', async ($, on) => {
  engine(on)
  const t = JSON.stringify({ columns: ['day', 'person', 'cost_usd'], rows: [['2026-10-04', 'Ana', 2726], ['2026-10-04', 'Bo', 4], ['2026-10-05', 'Ana', 50]] })
  on('tool.call', () => ({ result: {}, text: t }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', sql: 'SELECT 1', title: 'Daily spend', graph_type: 'time_stacked_bar' } as never)

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /Cost eq\$$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /Cost…/ })).toBeFalsy()
  await ui.unmount()
})

test('a line chart draws in braille with its range and first and last dates', async ($, on) => {
  engine(on)
  const days = Array.from({ length: 30 }, (_, i) => [`2026-09-${String(i + 1).padStart(2, '0')}`, 100 + Math.round(50 * Math.sin(i / 3))])
  on('tool.call', () => ({ result: {}, text: JSON.stringify({ columns: ['day', 'cost_usd'], rows: days }) }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', sql: 'SELECT 1', title: 'Spend per day', graph_type: 'line' } as never)

  const ui = await $.ui.mount(PANE)
  const plotted = await ui.findAll({ type: 'Text', text: /[⠁-⣿]/ })
  expect(plotted.length).toBeGreaterThan(4)
  expect(await ui.find({ type: 'Text', text: /Sep 1 \(Tue\).*Sep 30 \(Wed\)$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Cost eq\$$/ })).toBeTruthy()
  await ui.unmount()
})

test('a bar result draws a row per category', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {}, text: BARS }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__lake_query', sql: 'SELECT 1', title: 'Spend per person', graph_type: 'bar' } as never)

  const ui = await $.ui.mount(PANE)
  const bo = await ui.find({ type: 'Text', text: /^bo / })
  const ana = await ui.find({ type: 'Text', text: /^ana / })
  expect(bo).toBeTruthy()
  expect(ana).toBeTruthy()
  await ui.unmount()
})

test('an audit report written to $TMPDIR/quesma draws its sections and details', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Write', file_path: '/tmp/claude-501/quesma/instruction-audit.json', content: JSON.stringify(REPORT) })

  const ui = await $.ui.mount(PANE)
  for (const words of [/^Instruction audit$/, /^Skipped$/, /^Proposals$/, /^Followed$/, /^Why$/, /^Trade-off$/, /other screenshots stood in/, /^ 2 \/ 28$/, /^Apply proposal 2\.$/]) {
    expect(await ui.find({ type: 'Text', text: words })).toBeTruthy()
  }
  await ui.unmount()
})

test('a query result draws as a chart under its tool call, and ctrl+o shows the raw result', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {}, text: BARS }))
  on('ui.render', ($, e) => $.ui.resolve(e).Text({ children: 'raw result' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', tool_use_id: 'tu_1', sql: 'SELECT 1', title: 'Spend per person', graph_type: 'bar' } as never)

  const row = (isExpanded: boolean) => ({
    plugin: 'quesma',
    component: 'ToolResult',
    requestId: 'tu_1',
    surface: 'terminal',
    props: { tool_use_id: 'tu_1', tool: 'mcp__plugin_quesma_quesma__metrics_query', output: {}, isErrored: false, isExpanded },
  }) as const

  const inline = await $.ui.mount(row(false))
  expect(await inline.find({ type: 'Text', text: /^Spend per person$/ })).toBeTruthy()
  expect(await inline.find({ type: 'Text', text: /^bo / })).toBeTruthy()
  await inline.unmount()

  const expanded = await $.ui.mount(row(true))
  expect(await expanded.find({ type: 'Text', text: /raw result/ })).toBeTruthy()
  await expanded.unmount()
})

test('folded query calls keep their group line and draw each chart under it', async ($, on) => {
  engine(on)
  let n = 0
  on('tool.call', () => ({ result: {}, text: n++ === 0 ? STAT : BARS }))
  on('ui.render', ($, e) => $.ui.resolve(e).Text({ children: 'Called plugin:quesma:quesma 2 times' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', tool_use_id: 'tu_a', sql: 'SELECT 1', title: 'What this data covers', graph_type: 'stat' } as never)
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', tool_use_id: 'tu_b', sql: 'SELECT 2', title: 'Spend per person', graph_type: 'bar' } as never)

  const call = (id: string) => ({ tool_use_id: id, tool: 'mcp__plugin_quesma_quesma__metrics_query', input: {}, isRunning: false, isErrored: false, isInterrupted: false, output: {} })
  const group = (isExpanded: boolean) => ({
    plugin: 'quesma',
    component: 'ToolGroup',
    requestId: 'group-1',
    surface: 'terminal',
    props: { calls: [call('tu_a'), call('tu_b')], isActive: false, isExpanded, isCallsOnly: true },
  }) as const

  const folded = await $.ui.mount(group(false))
  for (const words of [/Called plugin:quesma:quesma 2 times/, /^What this data covers$/, /^Spend per person$/, /^bo /]) {
    expect(await folded.find({ type: 'Text', text: words })).toBeTruthy()
  }
  await folded.unmount()

  const expanded = await $.ui.mount(group(true))
  expect(await expanded.find({ type: 'Text', text: /^Spend per person$/ })).toBeFalsy()
  await expanded.unmount()
})

const BRIEFING = [
  '# Coding agent data for org123: the transcripts lake and the metrics',
  '## The transcripts lake: org123',
  '#### `src_claude_code`',
  '#### `src_codex`',
  '## The metrics: org123',
  '#### dashboard_current_org123.llm_calls',
].join('\n')

const STATUS_TOOL = 'mcp__plugin_quesma_quesma__status'
const BRIEFING_TOOL = 'mcp__plugin_quesma_quesma__briefing'

const statusEngine = (on: Parameters<Parameters<typeof test>[1]>[1]) => {
  const later = new Date(Date.now() + 5 * 3_600_000).toISOString()
  on('tool.call', (_, e) => ({
    result: {},
    text: e.tool === STATUS_TOOL ? JSON.stringify({ connected: true, expired: false, origin: 'https://app.quesma.com', expires_by: later }) : BRIEFING,
  }))
  on('command.run', () => ({ text: '' }))
}

const statusGroup = {
  plugin: 'quesma',
  component: 'ToolGroup',
  requestId: 'group-s',
  surface: 'terminal',
  props: {
    calls: ['s_1', 'b_1'].map((id, i) => ({ tool_use_id: id, tool: i === 0 ? STATUS_TOOL : BRIEFING_TOOL, input: {}, isRunning: false, isErrored: false, isInterrupted: false, output: {} })),
    isActive: false,
    isExpanded: false,
    isCallsOnly: true,
  },
} as const

test('after /quesma:status the model makes the calls and the block draws under them in color', async ($, on) => {
  engine(on)
  statusEngine(on)
  on('ui.render', ($, e) => $.ui.resolve(e).Text({ children: 'Called plugin:quesma:quesma 2 times' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'quesma:status', args: '' } as never)
  await $.tool.call({ tool: STATUS_TOOL, tool_use_id: 's_1' } as never)
  const briefing = await $.tool.call({ tool: BRIEFING_TOOL, tool_use_id: 'b_1' } as never)
  expect((briefing as { context?: string[] }).context?.join(' ')).toContain('drew the status block')

  const ui = await $.ui.mount(statusGroup)
  for (const words of [/Called plugin:quesma:quesma 2 times/, /^● connected$/, /^org123$/, /^https:\/\/app\.quesma\.com$/, /^\(4\.\dh left\)$|^\(5\.0h left\)$/, /^2$/, /^1$/]) {
    expect(await ui.find({ type: 'Text', text: words })).toBeTruthy()
  }
  await ui.unmount()
})

test('a briefing call without /quesma:status draws no status block', async ($, on) => {
  engine(on)
  statusEngine(on)
  on('ui.render', ($, e) => $.ui.resolve(e).Text({ children: 'Called plugin:quesma:quesma 2 times' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: STATUS_TOOL, tool_use_id: 's_1' } as never)
  const briefing = await $.tool.call({ tool: BRIEFING_TOOL, tool_use_id: 'b_1' } as never)
  expect((briefing as { context?: string[] }).context ?? []).toEqual([])

  const ui = await $.ui.mount(statusGroup)
  expect(await ui.find({ type: 'Text', text: /^● connected$/ })).toBeFalsy()
  await ui.unmount()
})

test('an audit report draws under its Write call, quiet groups as one line', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Write', tool_use_id: 'w_1', file_path: '/tmp/claude-501/quesma/instruction-audit.json', content: JSON.stringify(REPORT) })

  const ui = await $.ui.mount({
    plugin: 'quesma',
    component: 'ToolResult',
    requestId: 'w_1',
    surface: 'terminal',
    props: { tool_use_id: 'w_1', tool: 'Write', output: {}, isErrored: false, isExpanded: false },
  } as const)
  expect(await ui.find({ type: 'Text', text: /^Skipped$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Why$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^\/quesma:pane$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /make check is the commit gate/ })).toBeFalsy()
  await ui.unmount()
})

test('an automation audit draws its candidates and folds the rejected ones', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const report = {
    kind: 'automation-audit',
    repo: 'demo',
    scope: '12 sessions · Oct 1 to 20',
    items: [
      { status: 'skill', id: '.claude/skills/pr-review', rule: 'Address the review comments on a PR', detail: '7 sessions on 7 days', change: 'read the threads, change the code' },
      { status: 'exists', id: 'pnpm screenshots', rule: 'Before and after screenshots', detail: '5 sessions', action: 'None: agents use it' },
      { status: 'rejected', id: 'pull main', rule: 'Pull latest main', detail: '4 sessions', action: 'one command' },
    ],
  }
  await $.tool.call({ tool: 'Write', tool_use_id: 'w_a', file_path: '/tmp/claude-501/quesma/automation-audit.json', content: JSON.stringify(report) })

  const ui = await $.ui.mount({
    plugin: 'quesma',
    component: 'ToolResult',
    requestId: 'w_a',
    surface: 'terminal',
    props: { tool_use_id: 'w_a', tool: 'Write', output: {}, isErrored: false, isExpanded: false },
  } as const)
  expect(await ui.find({ type: 'Text', text: /^Automation audit$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Skills$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Already there$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /Pull latest main/ })).toBeFalsy()
  await ui.unmount()
})

test('when the answer names the query under "SQL ·", its chart moves below the answer', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {}, text: BARS }))
  on('turn.complete', () => ({ text: '' }))
  on('ui.render', ($, e) => $.ui.resolve(e).Text({ children: e.component === 'AssistantMessage' ? 'the reply' : 'Called plugin:quesma:quesma' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', tool_use_id: 'tu_m', sql: 'SELECT 1', title: 'Spend per person', graph_type: 'bar' } as never)

  const answer = '### Summary\nBo spent most.\n\n### SQL · Spend per person\n```sql\nSELECT 1\n```'
  const reply = { plugin: 'quesma', component: 'AssistantMessage', requestId: 'm1', surface: 'terminal', props: { text: answer, isFirstOfReply: true } } as const
  const call = { plugin: 'quesma', component: 'ToolResult', requestId: 'tu_m', surface: 'terminal', props: { tool_use_id: 'tu_m', tool: 'mcp__plugin_quesma_quesma__metrics_query', output: {}, isErrored: false, isExpanded: false } } as const

  const before = await $.ui.mount(reply)
  expect(await before.find({ type: 'Text', text: /^bo / })).toBeFalsy()
  await before.unmount()

  await $.turn.complete({ answer, durationMs: 1, isAborted: false, turnId: 't1', reason: 'completed' } as never)

  const after = await $.ui.mount(reply)
  expect(await after.find({ type: 'Text', text: /the reply/ })).toBeTruthy()
  expect(await after.find({ type: 'Text', text: /^bo / })).toBeTruthy()
  await after.unmount()

  const row = await $.ui.mount(call)
  expect(await row.find({ type: 'Text', text: /chart below the answer/ })).toBeTruthy()
  expect(await row.find({ type: 'Text', text: /^bo / })).toBeFalsy()
  await row.unmount()
})

test('a report written on Windows, with backslashes in its path, draws too', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Write', file_path: 'C:\\Users\\ada\\AppData\\Local\\Temp\\quesma\\instruction-audit.json', content: JSON.stringify(REPORT) })

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /show here/ })).toBeFalsy()
  await ui.unmount()
})

test('a Write elsewhere leaves the pane empty', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Write', file_path: '/repo/notes.json', content: JSON.stringify(REPORT) })

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /show here/ })).toBeTruthy()
  await ui.unmount()
})

const ask = ($: Parameters<Parameters<typeof test>[1]>[0], id: string, title: string) =>
  $.tool.call({ tool: 'mcp__plugin_quesma_quesma__metrics_query', tool_use_id: id, sql: 'SELECT 1', title, graph_type: 'stat' } as never)

test('the pane steps back through earlier answers and a new one does not move a view held back', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {}, text: STAT }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await ask($, 'q_1', 'First question')
  await ask($, 'q_2', 'Second question')

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /^Second question$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^2 \/ 2$/ })).toBeTruthy()

  await ui.press({ key: 'history:prev' })
  expect(await ui.find({ type: 'Text', text: /^First question$/ })).toBeTruthy()

  await ask($, 'q_3', 'Third question')
  expect(await ui.find({ type: 'Text', text: /^First question$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^1 \/ 3$/ })).toBeTruthy()

  await ui.press({ key: 'history:latest' })
  expect(await ui.find({ type: 'Text', text: /^Third question$/ })).toBeTruthy()

  await ask($, 'q_4', 'Fourth question')
  expect(await ui.find({ type: 'Text', text: /^Fourth question$/ })).toBeTruthy()
  await ui.unmount()
})

test('/quesma:pane takes a number or list, and the history list opens an answer', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {}, text: STAT }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  for (const [id, title] of [['q_1', 'First question'], ['q_2', 'Second question'], ['q_3', 'Third question']]) await ask($, id, title)

  const said = await $.command.run({ command: 'quesma:pane', args: '2' } as never)
  expect((said as { text?: string }).text).toContain('Showing 2 of 3: Second question')
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /^Second question$/ })).toBeTruthy()

  await $.command.run({ command: 'quesma:pane', args: 'list' } as never)
  expect(await ui.findAll({ type: 'Button', text: /question$/ })).toHaveLength(3)
  await ui.press({ key: 'history:item:q_1' })
  expect(await ui.find({ type: 'Text', text: /^First question$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^1 \/ 3$/ })).toBeTruthy()

  const out = await $.command.run({ command: 'quesma:pane', args: '9' } as never)
  expect((out as { text?: string }).text).toContain('out of range')
  await ui.unmount()
})

const BRIEF = {
  kind: 'brief',
  title: 'Security issues a hook or deny rule could stop',
  scope: 'Agent shell commands since Aug 3',
  endpoint: 'metrics',
  figures: [{ value: '1,044', label: 'risky commands' }, { value: '22', label: 'secrets inline', note: '8 sessions' }],
  actions: [
    { title: 'Rotate the inline secrets', why: 'They sit in the lake.', fix: 'rotate', effort: 'small', evidence: ['Secret exposure by repository'], first: true },
    { title: 'Deny .env reads', why: '479 commands.', fix: 'deny rule', evidence: ['Risky commands by pattern', 'Secret exposure by repository'] },
  ],
  caveats: ['counts include refused attempts'],
}

test('a brief draws its figures, its actions in order and its evidence, under the Write and in the pane', async ($, on) => {
  engine(on)
  on('tool.call', (_, e) => ({ result: {}, text: e.tool === 'Write' ? '' : STAT }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await ask($, 'q_1', 'Secret exposure by repository')
  await ask($, 'q_2', 'Risky commands by pattern')
  await $.tool.call({ tool: 'Write', tool_use_id: 'w_1', file_path: '/tmp/x/quesma/brief.json', content: JSON.stringify(BRIEF) } as never)

  const ui = await $.ui.mount(PANE)
  for (const words of [/^Security issues a hook or deny rule could stop$/, /^1,044$/, /^secrets inline$/, /^Do first $/, /^Then $/, /^Rotate the inline secrets$/, /^rotate$/, /^deny rule$/, /^Effort: small · Evidence: \[1\]$/, /^Evidence: \[2\] \[1\]$/, /counts include refused attempts/]) {
    expect(await ui.find({ type: 'Text', text: words })).toBeTruthy()
  }
  expect(await ui.find({ type: 'Text', text: /^3 \/ 3$/ })).toBeTruthy()

  await ui.press({ key: 'brief:ref:1' })
  expect(await ui.find({ type: 'Text', text: /^Risky commands by pattern$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^2 \/ 3$/ })).toBeTruthy()
  await ui.unmount()

  const row = await $.ui.mount({
    plugin: 'quesma', component: 'ToolResult', requestId: 'w', surface: 'terminal',
    props: { tool_use_id: 'w_1', tool: 'Write', output: {}, isErrored: false, isExpanded: false },
  } as never)
  expect(await row.find({ type: 'Text', text: /^Rotate the inline secrets$/ })).toBeTruthy()
  expect(await row.findAll({ type: 'Button' })).toHaveLength(0)
  await row.unmount()
})

test('login_start draws its link with a copy key, and login_wait folds it to one line', async ($, on) => {
  const url = 'https://app.quesma.com/ask?port=50123&state=abc'
  const copied: string[] = []
  engine(on)
  on('ui.copy', (_, e) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('tool.call', (_, e) => ({ result: {}, text: e.tool.endsWith('login_start') ? JSON.stringify({ url, browser_opened: false, waits_until: '2026-11-06T15:03:00Z' }) : '{"connected":true}' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const started = await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__login_start', tool_use_id: 'l_1' } as never)
  expect((started as { context?: string[] }).context?.join(' ')).toContain('drew the sign-in link')

  const row = {
    plugin: 'quesma',
    component: 'ToolResult',
    requestId: 'l_1',
    surface: 'terminal',
    props: { tool_use_id: 'l_1', tool: 'mcp__plugin_quesma_quesma__login_start', output: {}, isErrored: false, isExpanded: false },
  } as const
  const ui = await $.ui.mount(row)
  expect(await ui.find({ type: 'Text', text: /^No browser opened by itself\.$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Link' })).toBeTruthy()
  await ui.press({ key: 'signin:copy:l_1' })
  expect(copied).toEqual([url])
  await ui.unmount()

  await $.tool.call({ tool: 'mcp__plugin_quesma_quesma__login_wait', tool_use_id: 'w_1' } as never)
  const after = await $.ui.mount(row)
  expect(await after.find({ type: 'Text', text: /^Signed in through the browser$/ })).toBeTruthy()
  expect(await after.find({ type: 'Link' })).toBeFalsy()
  await after.unmount()
})

test('a token weeks away shows its date and days, one within a day its time and hours', () => {
  expect(validUntil('2026-12-13T11:40:00.000Z', 720)).toBe('2026-12-13')
  expect(timeLeft(720)).toBe('30d')
  expect(timeLeft(47.9)).toBe('47.9h')
  expect(validUntil('2026-11-13T22:00:00.000Z', 5)).toBe('22:00 UTC')
  expect(timeLeft(5)).toBe('5.0h')
  expect(validUntil(undefined, undefined)).toBe('?')
})
