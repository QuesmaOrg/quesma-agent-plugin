// The dashboard's dark tokens, copied from its stylesheet and theme (dark).
export const INK = {
  text1: '#ffffff',
  text2: '#dedbd5',
  muted: '#a7a198',
  grid: '#302b26',
  axis: '#756e66',
  border: '#6a625b',
  accentHot: '#e07a62',
  chart: '#7185ee',
  eq: '#b8d0e0',
  good: '#83bd92',
  warn: '#d3b64f',
  bad: '#ff8f7d',
  sage: '#91a88a',
  signal: '#e2c760',
}

export const PROVIDERS: Record<string, string> = {
  claude: '#e8734f',
  'claude-code': '#e8734f',
  anthropic: '#e8734f',
  codex: '#10b995',
  openai: '#10b995',
  cursor: '#70a8cf',
}

export const providerColor = (value: string) => {
  const v = value.toLowerCase()
  if (PROVIDERS[v]) return PROVIDERS[v]
  if (v.startsWith('claude')) return PROVIDERS.claude
  if (/^(gpt|o\d)/.test(v)) return PROVIDERS.openai
  return undefined
}

export const CATEGORY = [
  '#70a8cf', '#e68a45', '#79ad6e', '#aa94d2', '#ff6b6b', '#d58aaa', '#e2c760', '#c99d62',
  '#7c83e8', '#c8c064', '#54c4d8', '#b5cf63', '#d57adf', '#ff9e7a', '#69d2a1', '#a5a1ff',
]

type Status = { mark: string; label: string; color: string }

export const status = (s: string): Status => STATUS[s] ?? { mark: '·', label: s, color: INK.muted }

const STATUS: Record<string, Status> = {
  conflict: { mark: '⇄', label: 'Conflict', color: INK.bad },
  wrong: { mark: '✖', label: 'Wrong', color: INK.bad },
  skipped: { mark: '✖', label: 'Skipped', color: INK.bad },
  stale: { mark: '⚠', label: 'Stale', color: INK.warn },
  missing: { mark: '∅', label: 'Missing', color: INK.sage },
  duplicate: { mark: '≡', label: 'Duplicate', color: INK.chart },
  vague: { mark: '~', label: 'Vague', color: INK.warn },
  proposal: { mark: '✚', label: 'Proposals', color: INK.accentHot },
  script: { mark: '›', label: 'Scripts', color: INK.good },
  hook: { mark: '↯', label: 'Hooks', color: INK.signal },
  skill: { mark: '✦', label: 'Skills', color: INK.accentHot },
  exists: { mark: '↺', label: 'Already there', color: INK.sage },
  untestable: { mark: '?', label: 'Untestable', color: INK.eq },
  followed: { mark: '✔', label: 'Followed', color: INK.good },
  unused: { mark: '·', label: 'Not exercised', color: INK.muted },
  rejected: { mark: '×', label: 'Rejected', color: INK.muted },
}

export const ORDER = ['conflict', 'wrong', 'skipped', 'stale', 'missing', 'duplicate', 'vague', 'proposal', 'script', 'hook', 'skill', 'exists', 'untestable', 'followed', 'unused', 'rejected']

export const COMPACT = new Set(['followed', 'unused', 'rejected'])

export const TITLES: Record<string, string> = {
  'rule-compliance': 'Rule compliance',
  'instruction-hygiene': 'Instruction hygiene',
  'instruction-review': 'Instruction review',
  'instruction-audit': 'Instruction audit',
  'doc-audit': 'Documentation audit',
  'automation-audit': 'Automation audit',
}
