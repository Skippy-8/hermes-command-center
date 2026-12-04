"use client"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react"
import {
  get,
  post,
  type Project,
  type RunSummary,
  type ModelChange,
} from "@/lib/api"
import {
  approvals,
  createView,
  reduceEvent,
  type RunEvent,
  type RunView,
} from "@/lib/run-state"
import { toast } from "sonner"

export function useController() {
  const [projects, setProjects] = useState<Project[]>([])
  const [projectId, setProjectId] = useState("")
  const [model, setModel] = useState("")
  const [modelChange, setModelChange] = useState<ModelChange | null>(null)
  const [runs, setRuns] = useState<Record<string, RunView>>({})
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const sources = useRef(new Map<string, EventSource>())
  const cursors = useRef(new Map<string, number>())
  const queue = useRef<{ run: string; event: RunEvent }[]>([])
  const frame = useRef<number | null>(null)
  const refresh = useCallback(async () => {
    try {
      const [p, r] = await Promise.all([
        get<{ projects: Project[] }>("projects"),
        get<{ runs: RunSummary[] }>("runs"),
      ])
      setProjects(p.projects)
      setProjectId((id) =>
        p.projects.some((p) => p.id === id) ? id : (p.projects[0]?.id ?? "")
      )
      setRuns((old) =>
        Object.fromEntries(
          r.runs.map((summary) => [
            summary.id,
            old[summary.id]
              ? { ...old[summary.id], summary }
              : createView(summary),
          ])
        )
      )
      setError("")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Bridge unavailable")
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    // Synchronize the initial external bridge and persisted draft snapshots.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh()
    void get<{ default: string }>("models")
      .then((m) => {
        setModel(m.default)
        try {
          const saved = JSON.parse(
            sessionStorage.getItem("hermes-model-change") || "null"
          )
          if (
            saved &&
            typeof saved.current === "string" &&
            typeof saved.backup_path === "string" &&
            (saved.previous === null || typeof saved.previous === "string")
          )
            setModelChange(saved)
        } catch {}
      })
      .catch(() => setModel("Default unavailable"))
    const timer = setInterval(refresh, 10000)
    try {
      const saved = JSON.parse(sessionStorage.getItem("hermes-draft") || "null")
      if (saved) {
        setDraft(saved.text)
        setProjectId(saved.projectId)
      }
    } catch {}
    return () => clearInterval(timer)
  }, [refresh])
  useEffect(() => {
    try {
      sessionStorage.setItem(
        "hermes-draft",
        JSON.stringify({ text: draft, projectId })
      )
    } catch {}
  }, [draft, projectId])
  useEffect(() => {
    for (const run of Object.values(runs)) {
      if (sources.current.has(run.summary.id)) continue
      const id = run.summary.id
      const source = new EventSource(
        `/api/bridge/runs/${id}/events?after=${cursors.current.get(id) ?? 0}`
      )
      sources.current.set(id, source)
      source.onopen = () =>
        setRuns((old) =>
          old[id] ? { ...old, [id]: { ...old[id], disconnected: false } } : old
        )
      source.onerror = () =>
        setRuns((old) =>
          old[id] ? { ...old, [id]: { ...old[id], disconnected: true } } : old
        )
      for (const type of [
        "status",
        "init",
        "model",
        "user",
        "thought",
        "text",
        "tool",
        "usage",
        "session_info",
        "approval",
        "approval_resolved",
        "turn_end",
        "done",
        "gap",
      ])
        source.addEventListener(type, (raw) => {
          const e = raw as MessageEvent
          let data: Record<string, unknown>
          try {
            data = JSON.parse(e.data)
          } catch {
            return
          }
          const seq = Number(e.lastEventId) || 0
          if (seq && seq <= (cursors.current.get(id) ?? 0)) return
          if (seq) cursors.current.set(id, seq)
          queue.current.push({
            run: id,
            event: { id: seq, type, data, at: Date.now() },
          })
          const flush = () => {
            if (frame.current !== null) cancelAnimationFrame(frame.current)
            frame.current = null
            const batch = queue.current.splice(0)
            setRuns((old) => {
              const next = { ...old }
              for (const entry of batch)
                if (next[entry.run])
                  next[entry.run] = reduceEvent(next[entry.run], entry.event)
              return next
            })
          }
          if (type !== "text" && type !== "thought") flush()
          else if (frame.current === null)
            frame.current = requestAnimationFrame(flush)
          if (type === "done") source.close()
        })
    }
  }, [runs])
  useEffect(
    () => () => {
      for (const s of sources.current.values()) s.close()
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    },
    []
  )
  const pending = Object.values(runs)
    .flatMap((run) => approvals(run).map((approval) => ({ run, approval })))
    .sort((a, b) => a.approval.expires_at - b.approval.expires_at)

  async function send() {
    if (!draft.trim() || busy) return
    const text = draft
    setBusy(true)
    try {
      const selected = selectedId ? runs[selectedId] : null
      if (
        selected?.summary.status === "idle" &&
        selected.summary.transport === "acp"
      )
        await post(`runs/${selectedId}/messages`, { prompt: text })
      else {
        const summary = await post<RunSummary>("runs", {
          project_id: projectId,
          prompt: text,
          transport: "auto",
        })
        setRuns((old) => ({ ...old, [summary.id]: createView(summary) }))
        setSelectedId(summary.id)
      }
      setDraft("")
      await refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send task")
    } finally {
      setBusy(false)
    }
  }
  async function answer(runId: string, approvalId: string, optionId: string) {
    await post(`runs/${runId}/approvals/${approvalId}`, { option_id: optionId })
    toast.success(
      optionId.startsWith("allow") ? "Permission sent" : "Permission denied"
    )
  }
  async function control(id: string, action: "cancel" | "close") {
    try {
      await post(`runs/${id}/${action}`)
      await refresh()
      toast.success(
        action === "close" ? "Run closed" : "Cancellation requested"
      )
    } catch (e) {
      toast.error(String(e))
    }
  }
  function recordModelChange(change: ModelChange) {
    setModelChange(change)
    try {
      sessionStorage.setItem("hermes-model-change", JSON.stringify(change))
    } catch {}
  }
  return {
    modelChange,
    recordModelChange,
    projects,
    projectId,
    setProjectId,
    model,
    setModel,
    runs,
    selectedId,
    setSelectedId,
    draft,
    setDraft,
    loading,
    error,
    busy,
    refresh,
    send,
    answer,
    control,
    pending,
  }
}
type Controller = ReturnType<typeof useController>
const Context = createContext<Controller | null>(null)
export function AppProvider({ children }: { children: React.ReactNode }) {
  const state = useController()
  return <Context.Provider value={state}>{children}</Context.Provider>
}
export function useApp() {
  const state = useContext(Context)
  if (!state) throw new Error("Missing AppProvider")
  return state
}
