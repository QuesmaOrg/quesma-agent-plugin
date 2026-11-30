export type Cell = string | number | boolean | null

export type QueryView = {
  kind: 'query'
  endpoint: 'lake' | 'metrics'
  title: string
  graph: string
  columns: string[]
  rows: Cell[][]
  ms?: number
  error?: string
  at: string
}

export type ReportItem = {
  status: string
  id?: string
  rule?: string
  detail?: string
  evidence?: string[]
  action?: string
  change?: string
  tradeoff?: string
}

export type Report = {
  kind: string
  repo?: string
  scope?: string
  next?: string
  items: ReportItem[]
}

export type ReportView = { kind: 'report'; path: string; report: Report; at: string }

export type BriefFigure = { value: string; label: string; note?: string }

export type BriefAction = {
  title: string
  why?: string
  fix?: string
  effort?: string
  evidence?: string[]
  first?: boolean
}

export type Brief = {
  kind: 'brief'
  title: string
  scope?: string
  endpoint?: 'lake' | 'metrics'
  figures?: BriefFigure[]
  findings?: string[]
  actions?: BriefAction[]
  caveats?: string[]
}

export type BriefView = { kind: 'brief'; path: string; brief: Brief; at: string }

export type View = QueryView | ReportView | BriefView

export type StatusView = {
  connected: boolean
  expired: boolean
  origin?: string
  org?: string
  expiresBy?: string
  lakeTables?: number
  metricsTables?: number
  error?: string
}

export type SignIn = {
  url: string
  opened: boolean
  until?: string
  done?: boolean
}

declare module 'claude-code' {
  interface PluginState {
    quesma: {
      view: View | null
      pinned: string | null
      listing: boolean
      calls: Record<string, QueryView>
      moved: Record<string, string>
      reports: Record<string, ReportView | BriefView>
      statusAsked: boolean
      pendingStatus: StatusView | null
      statuses: Record<string, StatusView>
      signIns: Record<string, SignIn>
    }
  }
}
