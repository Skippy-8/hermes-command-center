// Browser-side calls. Everything goes to this app's own /api/bridge/*, never to the bridge directly.

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/bridge/${path}`, { cache: "no-store", ...init })
  const text = await res.text()
  let data: unknown = undefined
  try {
    data = text ? JSON.parse(text) : undefined
  } catch {
    // non-JSON error body
  }
  if (!res.ok) {
    const d = data as
      { message?: string; detail?: string; error?: string } | undefined
    throw new ApiError(
      d?.message ?? d?.detail ?? d?.error ?? `HTTP ${res.status}`,
      res.status
    )
  }
  return data as T
}

export const get = <T>(path: string, signal?: AbortSignal) =>
  call<T>(path, { signal })

export const post = <T>(path: string, body?: unknown) =>
  call<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  })

export type Project = { id: string; name: string; path: string }

export type RunSummary = {
  id: string
  project_id: string
  transport: "acp" | "oneshot"
  model: string | null
  status: RunStatus
  session_id: string | null
  created_at: number
  pending_approvals: string[]
  last_event_id: number
  error: string | null
}

export type RunStatus =
  | "starting"
  | "running"
  | "awaiting_approval"
  | "idle"
  | "closed"
  | "cancelled"
  | "error"

export type Handoff = {
  id: string
  from_agent: string | null
  cwd: string | null
  summary: string | null
  open_questions: string[]
  next_steps: string[]
  state: string
  created_at: string
  workspace: string
  project: string
}

export type MemoryProject = {
  workspace_name: string
  project_name: string
  page_count: number
}

export type MemoryHit = {
  path: string
  title: string
  snippet: string
  workspace_name?: string
  project_name?: string
}

export type SessionRecord = {
  id: string
  title: string | null
  display_name: string | null
  model: string | null
  cwd: string | null
  started_at: number
  ended_at: number | null
  last_activity_at: number | null
  message_count: number
  tool_call_count: number
  input_tokens: number | null
  output_tokens: number | null
  reasoning_tokens: number | null
  estimated_cost_usd: number | null
  git_branch: string | null
}
export type SessionMessage = {
  id: number
  role: string
  content: string | null
  reasoning: string | null
  tool_name: string | null
  tool_calls: string | null
}
export type ModelInfo = {
  id: string
  owned_by: string | null
  context_length: number | null
  max_output_tokens: number | null
  input_modalities: string[] | null
}
export type ModelCatalog = { models: ModelInfo[]; default: string | null }
export type PingResult = {
  ok: boolean
  latency_ms: number | null
  error?: string
  status?: number
}
export type ModelChange = {
  previous: string | null
  current: string
  backup_path: string
}
export type ToolTestResult = {
  passed: boolean
  checks: Record<string, boolean>
  prompt_tokens: number | null
  completion_tokens: number | null
  ttfb_ms: number | null
  total_ms: number
  finish_reason: string | null
  tool_arguments: unknown
  text: string | null
}
export type AuditCheck = {
  id: string
  title: string
  status: "pass" | "fail" | "warning" | "unknown"
  evidence: string
}
export type AuditReport = {
  checked_at: string
  scope: string
  checks: AuditCheck[]
}
export type SkillInfo = {
  id: string
  name: string
  source: string
  folder: string
  description: string
}
export type ClaudeArchiveSession = {
  archive_id: string
  session_id: string
  project_path: string | null
  model: string | null
  started_at: number | null
  last_activity_at: number | null
  message_count: number
  imported: boolean
  title?: string
}
export type ClaudeArchiveMessage = {
  id: number
  role: string
  content: string
  timestamp: string | null
  model: string | null
}
export type ClaudeArchiveScan = {
  source: string
  sessions: ClaudeArchiveSession[]
  count: number
  imported_count: number
}

export type BlueprintField = {
  name: string
  type: "time" | "enum" | "text" | "weekdays"
  label: string
  default: string | null
  options: string[]
  choices?: { value: string; label: string }[]
  optional: boolean
  strict?: boolean
  help?: string
}
export type Blueprint = {
  key: string
  title: string
  description: string
  category: string
  tags: string[]
  source: "builtin" | "plugin"
  plugin: string | null
  scheduleHuman: string
  fields: BlueprintField[]
}
export type BotJob = {
  id: string
  name: string
  prompt: string | null
  schedule_display: string
  enabled: boolean
  state: string
  paused_reason: string | null
  created_at: string
  next_run_at: string | null
  last_run_at: string | null
  last_status: string | null
  last_error: string | null
  failure_streak: number
  deliver: string
  workdir: string | null
  firing_since: number | null
  active_run: { id: string; started_at: number; tool_call_count: number } | null
}
export type BotRun = {
  id: string
  title: string | null
  started_at: number
  ended_at: number | null
  end_reason: string | null
  model: string | null
  tool_call_count: number | null
  input_tokens: number | null
  output_tokens: number | null
  is_active: boolean
}
export type NativeBot = {
  key: string
  title: string
  description: string
  running: boolean
}
export type BotsOverview = {
  available: boolean
  error: string | null
  blueprints: Blueprint[]
  jobs: BotJob[]
  native: NativeBot[]
}
export type InboxItem = {
  id: string
  source: "cron" | "bridge"
  job_id: string | null
  title: string
  at: number
  at_iso: string
  kind: "report" | "failure"
  body: string
  read: boolean
}
export type InboxData = { items: InboxItem[]; unread: number }
