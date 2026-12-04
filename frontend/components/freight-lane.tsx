"use client"
import Link from "next/link"
import { isRunning, useBots } from "./bots-state"
import { ElapsedSince } from "./elapsed"

const SLEEPER = 14
const STEPS = 12 // the engine wraps around the 190px track; each step is one reported tool call

/** Background bots in the activity strip. The engine moves one sleeper per real tool call. */
export function FreightLane() {
  const { overview, arrivals } = useBots()
  const running = (overview?.jobs ?? []).filter(isRunning)
  const landed = arrivals.filter((a) => !running.some((j) => j.id === a.jobId))
  if (!running.length && !landed.length) return null
  return (
    <>
      <h3 className="freight-label">Background bots</h3>
      {running.map((job) => {
        const calls = job.active_run?.tool_call_count ?? 0
        // isRunning() guarantees one of the two exists.
        const started = (job.active_run?.started_at ?? job.firing_since) as number
        return (
          <Link key={job.id} href="/bots" className="run-row freight-row" data-state="live">
            <span className="signal" aria-hidden="true" />
            <strong className="min-w-0 truncate font-medium">{job.name}</strong>
            <span className="truncate text-muted-foreground">{project(job.workdir)}</span>
            <span className="truncate">
              Running · {calls} tool call{calls === 1 ? "" : "s"} · <ElapsedSince seconds={started} />
            </span>
            <code className="text-xs text-muted-foreground">{job.id.slice(0, 4)}</code>
            <span className="freight-track" role="img" aria-label={`${calls} tool calls so far`}>
              <span
                className="freight-engine"
                style={{ transform: `translateX(${(calls % STEPS) * SLEEPER}px)` }}
              />
            </span>
          </Link>
        )
      })}
      {landed.map((a) => (
        <Link
          key={`${a.jobId}-${a.at}`}
          href="/bots"
          className="run-row freight-row"
          data-state={a.failed ? "failed" : "arrived"}
        >
          <span className="signal" aria-hidden="true" />
          <strong className="min-w-0 truncate font-medium">{a.name}</strong>
          <span className="truncate text-muted-foreground">Scheduled bot</span>
          <span className="truncate" role="status">
            {a.failed ? "Failed · see inbox" : "Finished · result in inbox"}
          </span>
          <code className="text-xs text-muted-foreground">{a.jobId.slice(0, 4)}</code>
          <span className="freight-track" aria-hidden="true">
            <span className="freight-engine" />
          </span>
        </Link>
      ))}
    </>
  )
}

function project(workdir: string | null) {
  if (!workdir) return "All projects"
  return workdir.split("/").filter(Boolean).at(-1) ?? workdir
}
