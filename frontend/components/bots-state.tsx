"use client"
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { get, post, type BotJob, type BotsOverview, type InboxData } from "@/lib/api"

// A job is running when Hermes reports an active run, or while the bridge is firing it.
export const isRunning = (j: BotJob) => !!j.active_run || !!j.firing_since

export type Arrival = { jobId: string; name: string; at: number; failed: boolean }

function useBotsController() {
  const [overview, setOverview] = useState<BotsOverview | null>(null)
  const [inbox, setInbox] = useState<InboxData>({ items: [], unread: 0 })
  const [error, setError] = useState("")
  const [inboxOpen, setInboxOpen] = useState(false)
  // Finished-run events, kept briefly so the activity strip can show the arrival.
  const [arrivals, setArrivals] = useState<Arrival[]>([])
  const previous = useRef<Map<string, BotJob>>(new Map())

  const refresh = useCallback(async () => {
    try {
      const [o, i] = await Promise.all([get<BotsOverview>("bots"), get<InboxData>("inbox")])
      const landed: Arrival[] = []
      for (const job of o.jobs) {
        const before = previous.current.get(job.id)
        // Arrived: we saw it running and now it isn't, or Hermes recorded a new finished run
        // between two polls (short runs can start and end inside one polling interval).
        const finished =
          before &&
          !isRunning(job) &&
          (isRunning(before) || (!!job.last_run_at && job.last_run_at !== before.last_run_at))
        if (finished)
          landed.push({ jobId: job.id, name: job.name, at: Date.now(), failed: job.last_status === "error" })
      }
      previous.current = new Map(o.jobs.map((j) => [j.id, j]))
      if (landed.length) setArrivals((a) => [...landed, ...a].slice(0, 6))
      setOverview(o)
      setInbox(i)
      setError(o.available ? "" : o.error || "Hermes API unavailable")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Bridge unavailable")
    }
  }, [])

  const busy = !!overview && (overview.jobs.some(isRunning) || overview.native.some((n) => n.running))
  useEffect(() => {
    // Initial snapshot of external bridge state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh()
    const timer = setInterval(refresh, busy ? 3000 : 12000)
    return () => clearInterval(timer)
  }, [refresh, busy])

  useEffect(() => {
    if (!arrivals.length) return
    const timer = setTimeout(() => setArrivals((a) => a.filter((x) => Date.now() - x.at < 9000)), 9500)
    return () => clearTimeout(timer)
  }, [arrivals])

  async function act<T>(fn: () => Promise<T>, done?: string): Promise<T | undefined> {
    try {
      const result = await fn()
      if (done) toast.success(done)
      await refresh()
      return result
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Request failed")
      return undefined
    }
  }

  return {
    overview,
    inbox,
    error,
    arrivals,
    inboxOpen,
    setInboxOpen,
    refresh,
    create: (blueprint: string, values: Record<string, string>) =>
      act(() => post<BotJob>("bots/instantiate", { blueprint, values }), "Bot scheduled"),
    jobAction: (id: string, action: "pause" | "resume" | "trigger" | "delete") =>
      act(
        () => post(`bots/jobs/${id}/${action}`),
        { pause: "Bot paused", resume: "Bot resumed", trigger: "Bot dispatched", delete: "Bot removed" }[action]
      ),
    modelSweep: () => act(() => post("bots/native/model-sweep"), "Model sweep started"),
    markInbox: (id: string, action: "read" | "dismiss") =>
      act(() => post(`inbox/${encodeURIComponent(id)}/${action}`)),
  }
}

type BotsController = ReturnType<typeof useBotsController>
const Context = createContext<BotsController | null>(null)
export function BotsProvider({ children }: { children: React.ReactNode }) {
  const state = useBotsController()
  return <Context.Provider value={state}>{children}</Context.Provider>
}
export function useBots() {
  const state = useContext(Context)
  if (!state) throw new Error("Missing BotsProvider")
  return state
}
