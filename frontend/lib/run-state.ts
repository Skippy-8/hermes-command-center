import type { RunSummary } from "./api"

export type Tool = {
  type: "tool"
  tool_call_id: string
  title?: string
  kind?: string
  status?: string
  raw_input?: unknown
  raw_output?: unknown
  content?: unknown
  duration_ms?: number
  startedAt: number
}
export type Approval = {
  type: "approval"
  approval_id: string
  options: { option_id: string; name: string; kind: string }[]
  tool_call: Partial<Tool>
  expires_at: number
  outcome?: string
}
export type Part = { type: "thought" | "text"; text: string } | Tool | Approval
export type Turn = { id: string; user: string; items: Part[] }
export type RunView = {
  summary: RunSummary
  turns: Turn[]
  usage?: { used: number; size: number }
  title?: string
  lastEventId: number
  gap: boolean
  disconnected: boolean
  clearedAt?: number
}
export type RunEvent = {
  id: number
  type: string
  data: Record<string, unknown>
  at: number
}
export const terminal = (status: string) =>
  ["closed", "cancelled", "error"].includes(status)
export const createView = (summary: RunSummary): RunView => ({
  summary,
  turns: [],
  lastEventId: 0,
  gap: false,
  disconnected: false,
})
export const approvals = (run: RunView) =>
  run.turns.flatMap((t) =>
    t.items.filter((p): p is Approval => p.type === "approval" && !p.outcome)
  )
export function reduceEvent(view: RunView, event: RunEvent): RunView {
  if (event.id && event.id <= view.lastEventId) return view
  const { type, data: d, at } = event
  const v: RunView = {
    ...view,
    summary: { ...view.summary },
    lastEventId: event.id || view.lastEventId,
  }
  if (type === "status" || type === "done") {
    v.summary.status = d.status as RunSummary["status"]
    if (typeof d.error === "string") v.summary.error = d.error
    if (terminal(v.summary.status))
      v.turns = v.turns.map((t) => ({
        ...t,
        items: t.items.map((p) =>
          p.type === "approval" && !p.outcome
            ? { ...p, outcome: "cancelled" }
            : p
        ),
      }))
    return v
  }
  if (type === "gap") return { ...v, gap: true }
  if (type === "init") {
    v.summary.transport = d.transport as RunSummary["transport"]
    v.summary.session_id = d.session_id as string
    return v
  }
  if (type === "model") {
    v.summary.model = d.model as string
    return v
  }
  if (type === "session_info")
    return { ...v, title: typeof d.title === "string" ? d.title : v.title }
  if (
    type === "usage" &&
    typeof d.used === "number" &&
    typeof d.size === "number"
  )
    return { ...v, usage: { used: d.used, size: d.size } }
  if (type === "user")
    return {
      ...v,
      turns: [
        ...v.turns,
        { id: String(event.id), user: String(d.text ?? ""), items: [] },
      ],
    }
  if (
    !["text", "thought", "tool", "approval", "approval_resolved"].includes(type)
  )
    return v
  if (type === "tool" && String(d.tool_call_id).startsWith("perm-check-"))
    return v
  const turns = v.turns.length
    ? [...v.turns]
    : [{ id: "recovered", user: "Earlier turn", items: [] }]
  const t = {
    ...turns[turns.length - 1],
    items: [...turns[turns.length - 1].items],
  }
  turns[turns.length - 1] = t
  if (type === "text" || type === "thought") {
    const last = t.items[t.items.length - 1]
    if (last?.type === type)
      t.items[t.items.length - 1] = {
        ...last,
        text: last.text + String(d.text ?? ""),
      }
    else t.items.push({ type, text: String(d.text ?? "") })
  } else if (type === "tool") {
    const i = t.items.findIndex(
      (p) => p.type === "tool" && p.tool_call_id === d.tool_call_id
    )
    const old = i >= 0 ? (t.items[i] as Tool) : undefined
    const tool = {
      ...old,
      ...d,
      type: "tool",
      startedAt: old?.startedAt ?? at,
    } as Tool
    if (
      ["completed", "failed"].includes(tool.status ?? "") &&
      tool.duration_ms == null
    )
      tool.duration_ms = at - tool.startedAt
    if (i >= 0) t.items[i] = tool
    else t.items.push(tool)
  } else if (type === "approval") {
    const call = d.tool_call as Partial<Tool> | undefined
    if (call?.tool_call_id && call.raw_input != null) {
      t.items = t.items.map((p) =>
        p.type === "tool" &&
        p.tool_call_id === call.tool_call_id &&
        p.raw_input == null
          ? { ...p, raw_input: call.raw_input }
          : p
      )
    }
    if (!approvals(v).some((p) => p.approval_id === d.approval_id))
      t.items.push({ ...d, type: "approval" } as Approval)
  } else {
    for (let i = 0; i < turns.length; i++)
      turns[i] = {
        ...turns[i],
        items: turns[i].items.map((p) =>
          p.type === "approval" && p.approval_id === d.approval_id
            ? { ...p, outcome: String(d.outcome) }
            : p
        ),
      }
    if (String(d.outcome).startsWith("allow")) v.clearedAt = at
  }
  return { ...v, turns }
}
export const taskTitle = (v: RunView) =>
  v.title || v.turns[0]?.user || "Connecting to run…"
export function activity(v: RunView) {
  if (v.summary.status === "awaiting_approval" || approvals(v).length)
    return "Approval required"
  if (v.summary.status === "idle") return "Ready for follow-up"
  if (terminal(v.summary.status))
    return v.summary.status === "error"
      ? "Failed"
      : v.summary.status === "closed"
        ? "Closed"
        : "Cancelled"
  if (v.summary.status === "starting") return "Starting"
  const parts = v.turns.at(-1)?.items ?? []
  const tool = parts.findLast(
    (p) =>
      p.type === "tool" && ["in_progress", "pending"].includes(p.status ?? "")
  ) as Tool | undefined
  return tool
    ? tool.title || tool.kind || "Executing tool"
    : parts.at(-1)?.type === "text"
      ? "Responding"
      : "Thinking"
}
