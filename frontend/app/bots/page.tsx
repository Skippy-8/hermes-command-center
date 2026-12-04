"use client"
import { useState } from "react"
import { CircleAlert, CirclePlay, History, Pause, Play, Plus, Trash2 } from "lucide-react"
import { isRunning, useBots } from "@/components/bots-state"
import { Ago, ElapsedSince } from "@/components/elapsed"
import { SplitFlap } from "@/components/motion"
import { NoResults, PageError, PageLoading } from "@/components/page-feedback"
import { useBridgeQuery } from "@/lib/use-bridge-query"
import type { Blueprint, BlueprintField, BotJob, BotRun } from "@/lib/api"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"

const CATEGORY_ORDER = ["dev", "daily", "weekly", "general"]
const LABELS: Record<string, string> = {
  dev: "Developer bots",
  daily: "Daily",
  weekly: "Weekly",
  general: "Personal",
  local: "Command Center inbox",
  "bot-chat:default": "Hermes bot chat",
  everyday: "Every day",
  weekdays: "Weekdays",
  weekends: "Weekends",
}

function jobState(job: BotJob) {
  if (isRunning(job)) return "live"
  if (job.last_status === "error" || job.failure_streak > 0) return "held"
  if (!job.enabled || job.state === "paused") return "ended"
  return "idle"
}

function nextRun(job: BotJob) {
  if (!job.enabled || job.state === "paused") return "Paused"
  if (!job.next_run_at) return "--"
  const d = new Date(job.next_run_at)
  const day = d.toLocaleDateString(undefined, { weekday: "short" })
  return `${day} ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false })}`
}

export default function BotsPage() {
  const bots = useBots()
  const [setup, setSetup] = useState<Blueprint | null>(null)
  const [historyFor, setHistoryFor] = useState<BotJob | null>(null)
  const [deleting, setDeleting] = useState<BotJob | null>(null)
  const o = bots.overview

  if (!o && !bots.error) return <PageLoading />
  if (!o) return <PageError error={bots.error} retry={() => void bots.refresh()} />

  const groups = CATEGORY_ORDER.map((c) => ({
    category: c,
    items: o.blueprints.filter((b) => (b.category === c) || (c === "general" && !CATEGORY_ORDER.includes(b.category))),
  })).filter((g) => g.items.length)

  return (
    <div className="bots-layout">
      <section className="pane border-r" aria-labelledby="departures-title">
        <div className="pane-header">
          <h1 id="departures-title">Departures</h1>
          <span className="text-xs text-muted-foreground">
            Scheduled bots run through Hermes, even when this dashboard is closed.
          </span>
        </div>
        {!o.available && (
          <p className="state-note" role="alert">
            Hermes API unavailable · {o.error}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          {o.jobs.length === 0 ? (
            <NoResults
              title="No bots scheduled"
              description="Pick one from the catalog on the right. It runs on its schedule and reports to the inbox."
            />
          ) : (
            <table className="data-table departures">
              <thead>
                <tr>
                  <th>
                    <span className="sr-only">State</span>
                  </th>
                  <th>Bot</th>
                  <th>Schedule</th>
                  <th className="numeric">Next</th>
                  <th>Last run</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {o.jobs.map((job) => (
                  <tr key={job.id} data-state={jobState(job)}>
                    <td>
                      <span className="signal" aria-hidden="true" />
                    </td>
                    <td className="max-w-0">
                      <strong className="block truncate font-medium">{job.name}</strong>
                      {job.workdir && (
                        <code className="block truncate text-xs text-muted-foreground">{job.workdir}</code>
                      )}
                    </td>
                    <td className="font-mono text-xs">{job.schedule_display}</td>
                    <td className="numeric">
                      <SplitFlap value={nextRun(job)} />
                    </td>
                    <td className="text-xs">
                      {isRunning(job) ? (
                        <span className="text-occupied">
                          Running · {job.active_run?.tool_call_count ?? 0} tool calls ·{" "}
                          <ElapsedSince seconds={job.active_run?.started_at ?? job.firing_since ?? 0} />
                        </span>
                      ) : job.last_run_at ? (
                        <span className="flex items-center gap-1">
                          {job.last_status === "error" && (
                            <CircleAlert className="size-3.5 text-danger" aria-hidden="true" />
                          )}
                          {job.last_status === "error" ? "Failed" : "Ran"}{" "}
                          <Ago seconds={Date.parse(job.last_run_at) / 1000} />
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Not run yet</span>
                      )}
                    </td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Run ${job.name} now`}
                          disabled={isRunning(job)}
                          onClick={() => void bots.jobAction(job.id, "trigger")}
                        >
                          {isRunning(job) ? <Spinner /> : <Play />}
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={job.enabled ? `Pause ${job.name}` : `Resume ${job.name}`}
                          onClick={() => void bots.jobAction(job.id, job.enabled ? "pause" : "resume")}
                        >
                          {job.enabled ? <Pause /> : <CirclePlay />}
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`History for ${job.name}`}
                          onClick={() => setHistoryFor(job)}
                        >
                          <History />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Remove ${job.name}`}
                          onClick={() => setDeleting(job)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="border-t">
          <h2 className="px-4 pt-3 text-xs text-muted-foreground">Instruments</h2>
          {o.native.map((n) => (
            <div key={n.key} className="bot-catalog-row">
              <div className="min-w-0">
                <strong className="font-medium">{n.title}</strong>
                <p className="text-xs text-muted-foreground">{n.description}</p>
              </div>
              <Button size="sm" variant="outline" disabled={n.running} onClick={() => void bots.modelSweep()}>
                {n.running ? <Spinner data-icon="inline-start" /> : <Play data-icon="inline-start" />}
                {n.running ? "Running" : "Run now"}
              </Button>
            </div>
          ))}
        </div>
      </section>

      <section className="pane" aria-labelledby="catalog-title">
        <div className="pane-header">
          <h1 id="catalog-title">Add a bot</h1>
          <span className="text-xs text-muted-foreground">Hermes Automation Blueprints</span>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {groups.map((g) => (
            <div key={g.category}>
              <h2 className="px-4 pt-4 pb-1 text-xs text-muted-foreground">{LABELS[g.category] ?? g.category}</h2>
              {g.items.map((b) => (
                <div key={b.key} className="bot-catalog-row">
                  <div className="min-w-0">
                    <span className="flex items-center gap-2">
                      <strong className="font-medium">{b.title}</strong>
                      {b.source === "plugin" && <Badge variant="outline">Command Center</Badge>}
                    </span>
                    <p className="text-xs text-muted-foreground">{b.description}</p>
                    <p className="text-xs text-muted-foreground">Default: {b.scheduleHuman}</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setSetup(b)}>
                    <Plus data-icon="inline-start" />
                    Set up
                  </Button>
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      <SetupSheet blueprint={setup} onClose={() => setSetup(null)} />
      <HistorySheet job={historyFor} onClose={() => setHistoryFor(null)} />
      <AlertDialog open={!!deleting} onOpenChange={(v) => !v && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The schedule is deleted from Hermes. Reports already in the inbox stay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleting) void bots.jobAction(deleting.id, "delete")
                setDeleting(null)
              }}
            >
              Remove bot
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function initialValues(b: Blueprint) {
  return Object.fromEntries(b.fields.map((f) => [f.name, f.default ?? ""]))
}

function SetupSheet({ blueprint, onClose }: { blueprint: Blueprint | null; onClose: () => void }) {
  const bots = useBots()
  const [values, setValues] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [forKey, setForKey] = useState<string | null>(null)
  if (blueprint && forKey !== blueprint.key) {
    setForKey(blueprint.key)
    setValues(initialValues(blueprint))
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!blueprint) return
    setBusy(true)
    const created = await bots.create(blueprint.key, values)
    setBusy(false)
    if (created) onClose()
  }
  return (
    <Sheet open={!!blueprint} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="tool-sheet">
        {blueprint && (
          <form onSubmit={submit} className="flex h-full flex-col">
            <SheetHeader>
              <SheetTitle>{blueprint.title}</SheetTitle>
              <SheetDescription>{blueprint.description}</SheetDescription>
            </SheetHeader>
            <FieldGroup className="flex-1 overflow-auto px-4">
              {blueprint.fields.map((f) => (
                <SlotField
                  key={f.name}
                  field={f}
                  value={values[f.name] ?? ""}
                  onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))}
                />
              ))}
            </FieldGroup>
            <SheetFooter>
              <Button type="submit" disabled={busy}>
                {busy && <Spinner data-icon="inline-start" />}
                Schedule bot
              </Button>
            </SheetFooter>
          </form>
        )}
      </SheetContent>
    </Sheet>
  )
}

function SlotField({ field, value, onChange }: { field: BlueprintField; value: string; onChange: (v: string) => void }) {
  const id = `slot-${field.name}`
  const choices =
    field.choices ?? field.options.map((o) => ({ value: o, label: LABELS[o] ?? o }))
  return (
    <Field>
      <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
      {field.type === "time" ? (
        <Input id={id} type="time" required value={value} onChange={(e) => onChange(e.target.value)} />
      ) : field.type === "text" ? (
        <Input id={id} required={!field.optional} value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Select value={value || null} onValueChange={(v) => onChange(v ?? "")}>
          <SelectTrigger id={id} className="w-full">
            <SelectValue>{choices.find((c) => c.value === value)?.label ?? "Choose…"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {choices.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      )}
      {field.help && <FieldDescription>{field.help}</FieldDescription>}
    </Field>
  )
}

function HistorySheet({ job, onClose }: { job: BotJob | null; onClose: () => void }) {
  const q = useBridgeQuery<{ runs: BotRun[] }>(job ? `bots/jobs/${job.id}/runs?limit=30` : null)
  return (
    <Sheet open={!!job} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="tool-sheet flex flex-col">
        <SheetHeader>
          <SheetTitle>{job?.name} history</SheetTitle>
          <SheetDescription>Runs recorded by Hermes, newest first. Reports are in the inbox.</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-auto px-4">
          {q.loading ? (
            <PageLoading />
          ) : q.error ? (
            <PageError error={q.error} retry={q.reload} />
          ) : !q.data?.runs.length ? (
            <NoResults title="No runs yet" description="Use Run now, or wait for the schedule." />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Result</th>
                  <th className="numeric">Tool calls</th>
                  <th className="numeric">Tokens in / out</th>
                </tr>
              </thead>
              <tbody>
                {q.data.runs.map((r) => (
                  <tr key={r.id}>
                    <td className="text-xs">
                      <Ago seconds={r.started_at} />
                    </td>
                    <td className="text-xs">
                      {r.is_active ? "Running" : r.title?.startsWith("FAILED") ? "Failed" : r.end_reason ?? "Ended"}
                    </td>
                    <td className="numeric">{r.tool_call_count ?? "--"}</td>
                    <td className="numeric">
                      {(r.input_tokens ?? 0).toLocaleString()} / {(r.output_tokens ?? 0).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
