"use client"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import {
  Activity,
  BookOpen,
  Bot,
  Command as CommandIcon,
  Folder,
  Inbox,
  Plus,
  Radio,
  Settings2,
  ShieldCheck,
} from "lucide-react"
import { useApp } from "./app-state"
import { isRunning, useBots } from "./bots-state"
import { FreightLane } from "./freight-lane"
import { InboxSheet } from "./inbox-sheet"
import { PopCount } from "./motion"
import { headcode } from "@/lib/headcode"
import { activity, taskTitle, terminal } from "@/lib/run-state"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Kbd } from "./ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./ui/command"
import { Progress } from "./ui/progress"
import { Skeleton } from "./ui/skeleton"
import { toast } from "sonner"

function PermissionState({ at, fallback }: { at?: number; fallback: string }) {
  const [visible, setVisible] = useState(() => !!at && Date.now() - at < 1500)
  useEffect(() => {
    if (!at) return
    const t = setTimeout(
      () => setVisible(false),
      Math.max(0, at + 1500 - Date.now())
    )
    return () => clearTimeout(t)
  }, [at])
  return visible ? (
    <span className="truncate text-clear" role="status">
      Permission sent
    </span>
  ) : (
    <span className="truncate">{fallback}</span>
  )
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const app = useApp(),
    bots = useBots(),
    router = useRouter(),
    path = usePathname()
  useEffect(() => {
    const title: Record<string, string> = {
      "/": "Hermes Command Center",
      "/memory": "Memory & Handoffs · Hermes",
      "/projects": "Projects · Hermes",
      "/models": "Models · Hermes",
      "/audit": "Skills & Privacy · Hermes",
      "/bots": "Bots · Hermes",
    }
    document.title = app.pending.length
      ? `(${app.pending.length}) Held · Hermes`
      : title[path] || "Hermes Command Center"
  }, [path, app.pending.length])
  const [palette, setPalette] = useState(false)
  const [composerPending, setComposerPending] = useState(false)
  const [gateTarget, setGateTarget] = useState<string | null>(null)
  function focusComposer() {
    router.push("/")
    setComposerPending(true)
  }
  useEffect(() => {
    if (!composerPending || path !== "/") return
    const timer = setTimeout(() => {
      document.getElementById("composer")?.focus()
      setComposerPending(false)
    }, 100)
    return () => clearTimeout(timer)
  }, [composerPending, path])
  function jump(id: string, gate = false) {
    app.setSelectedId(id)
    router.push("/")
    if (gate) setGateTarget(id)
  }
  useEffect(() => {
    if (!gateTarget || path !== "/") return
    const timer = setTimeout(() => {
      document.querySelector<HTMLElement>("[data-approval-gate]")?.focus()
      setGateTarget(null)
    }, 100)
    return () => clearTimeout(timer)
  }, [gateTarget, path, app.selectedId])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || e.isComposing) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setPalette((v) => !v)
        return
      }
      if (e.altKey && e.code === "KeyA") {
        e.preventDefault()
        setPalette(false)
        if (app.pending[0]) jump(app.pending[0].run.summary.id, true)
        return
      }
      if (
        e.altKey &&
        ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"].includes(
          e.code
        )
      ) {
        e.preventDefault()
        setPalette(false)
        router.push(
          ["/", "/memory", "/projects", "/models", "/audit", "/bots"][
            Number(e.code.slice(-1)) - 1
          ]
        )
        return
      }
      if (e.altKey && e.code === "KeyI") {
        e.preventDefault()
        setPalette(false)
        bots.setInboxOpen(true)
        return
      }
      const typing =
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable ||
          !!e.target.closest("input,textarea,select,[role=dialog]"))
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === "/") {
        e.preventDefault()
        focusComposer()
      }
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  })
  const runs = Object.values(app.runs).sort((a, b) => {
    const rank = (s: string) =>
      s === "awaiting_approval"
        ? 0
        : ["starting", "running"].includes(s)
          ? 1
          : s === "idle"
            ? 2
            : 3
    return (
      rank(a.summary.status) - rank(b.summary.status) ||
      b.summary.created_at - a.summary.created_at
    )
  })
  const visible = runs.filter(
    (r) => !terminal(r.summary.status) || r.summary.id === app.selectedId
  )
  const nav = [
    { href: "/", label: "Mission Control", icon: Activity, key: "⌥1" },
    { href: "/memory", label: "Memory & Handoffs", icon: BookOpen, key: "⌥2" },
    { href: "/projects", label: "Projects", icon: Folder, key: "⌥3" },
    { href: "/models", label: "Models", icon: Settings2, key: "⌥4" },
    { href: "/audit", label: "Skills & Privacy", icon: ShieldCheck, key: "⌥5" },
    { href: "/bots", label: "Bots", icon: Bot, key: "⌥6" },
  ]
  const botsRunning = bots.overview?.jobs.filter(isRunning).length ?? 0
  return (
    <div className="app-frame">
      <a className="skip-link" href="#workspace">
        Skip to workspace
      </a>
      <nav className="nav-rail" aria-label="Main navigation">
        <Radio className="mb-3 size-5 text-occupied" aria-label="Hermes" />
        {nav.map((n) => (
          <Tooltip key={n.href}>
            <TooltipTrigger
              render={
                <Button
                  size="icon"
                  variant={path === n.href ? "secondary" : "ghost"}
                  nativeButton={false}
                  render={<Link href={n.href} />}
                  aria-label={n.label}
                  aria-current={path === n.href ? "page" : undefined}
                />
              }
            >
              <n.icon />
            </TooltipTrigger>
            <TooltipContent side="right">
              {n.label} <Kbd>{n.key}</Kbd>
            </TooltipContent>
          </Tooltip>
        ))}
        <span className="mt-auto pb-3 text-xs text-muted-foreground [writing-mode:vertical-rl]">
          Local supervisor
        </span>
      </nav>
      <div className="app-main">
        <header className="top-bar">
          <Link href="/" className="mr-2 font-semibold">
            Hermes
          </Link>
          <span className="text-xs text-muted-foreground">New tasks</span>
          <Select
            value={app.projectId || null}
            onValueChange={(v) => app.setProjectId(v ?? "")}
          >
            <SelectTrigger
              size="sm"
              aria-label="Project for new tasks"
              className="max-w-60"
            >
              <SelectValue>
                {app.projects.find((p) => p.id === app.projectId)?.name ||
                  "Select project"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {app.projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <span
            className="max-w-80 truncate font-mono text-xs text-muted-foreground"
            title={app.model}
          >
            Default: {app.model || "Loading…"}
          </span>
          <span className="ml-auto text-xs" role="status">
            {app.pending.length
              ? `${app.pending.length} approval${app.pending.length === 1 ? "" : "s"} required`
              : `${runs.filter((r) => r.summary.status === "running").length} running`}
            {botsRunning > 0 && ` · ${botsRunning} bot${botsRunning === 1 ? "" : "s"} working`}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => bots.setInboxOpen(true)}
            aria-label={`Inbox, ${bots.inbox.unread} unread (Option I)`}
          >
            <Inbox data-icon="inline-start" />
            Inbox
            {bots.inbox.unread > 0 && (
              <Badge variant="secondary" className="tabular-nums">
                <PopCount value={bots.inbox.unread} />
              </Badge>
            )}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPalette(true)}
            aria-label="Open command palette ⌘K"
          >
            <CommandIcon />
            <Kbd>⌘K</Kbd>
          </Button>
        </header>
        {app.error && (
          <div className="bridge-error" role="alert">
            <span>Bridge unavailable · {app.error}</span>
            <Button
              size="xs"
              variant="outline"
              onClick={() => void app.refresh()}
            >
              Retry connection
            </Button>
          </div>
        )}
        <section className="run-overview" aria-label="Run overview">
          <div className="flex items-center justify-between px-4 py-2">
            <h2 className="text-xs text-muted-foreground">Current activity</h2>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                app.setSelectedId(null)
                focusComposer()
              }}
            >
              <Plus />
              New task
            </Button>
          </div>
          {app.loading ? (
            <div className="px-4 pb-3">
              <Skeleton className="h-8 w-full" />
            </div>
          ) : visible.length ? (
            visible.map((v) => {
              const project = app.projects.find(
                  (p) => p.id === v.summary.project_id
                ),
                selected = v.summary.id === app.selectedId
              const state =
                v.summary.status === "awaiting_approval"
                  ? "held"
                  : terminal(v.summary.status)
                    ? "ended"
                    : v.summary.status === "idle"
                      ? "idle"
                      : "live"
              return (
                <button
                  key={v.summary.id}
                  className="run-row"
                  data-state={state}
                  aria-pressed={selected}
                  onClick={() => jump(v.summary.id)}
                >
                  <span className="signal" aria-hidden="true" />
                  <span className="min-w-0 truncate">
                    <strong className="font-medium">{taskTitle(v)}</strong>
                    {selected && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {project?.path} · {v.summary.transport.toUpperCase()} ·{" "}
                        {v.summary.model || "Default model"}
                      </span>
                    )}
                  </span>
                  <span className="truncate text-muted-foreground">
                    {project?.name || "Project unavailable"}
                  </span>
                  <PermissionState
                    key={v.clearedAt ?? 0}
                    at={v.clearedAt}
                    fallback={activity(v)}
                  />
                  <code className="text-xs text-muted-foreground">
                    {headcode(v.summary.id)}
                  </code>
                  <span className="context-budget">
                    <Progress
                      aria-label={`Context usage for ${headcode(v.summary.id)}`}
                      value={
                        v.usage?.size
                          ? Math.min(
                              100,
                              Math.max(0, (v.usage.used / v.usage.size) * 100)
                            )
                          : 0
                      }
                    />
                    <span>
                      {v.usage
                        ? `${v.usage.used.toLocaleString()} / ${v.usage.size.toLocaleString()}`
                        : "Context not reported"}
                    </span>
                  </span>
                </button>
              )
            })
          ) : (
            <p className="px-4 pb-4 text-sm text-muted-foreground">
              No active runs. Choose a project and dispatch your first task.
            </p>
          )}
          <FreightLane />
        </section>
        <main id="workspace" className="workspace" tabIndex={-1}>
          {children}
        </main>
      </div>
      <CommandDialog
        open={palette}
        onOpenChange={setPalette}
        className="data-open:animate-none data-closed:animate-none"
        title="Hermes commands"
      >
        <Command>
          <CommandInput placeholder="Find a run, project or action…" />
          <CommandList>
            <CommandEmpty>No matching commands.</CommandEmpty>
            <CommandGroup heading="Waiting on you">
              {app.pending.flatMap(({ run, approval }) =>
                approval.options
                  .filter((o) => ["deny", "allow_once"].includes(o.option_id))
                  .map((o) => (
                    <CommandItem
                      key={`${approval.approval_id}-${o.option_id}`}
                      value={`${headcode(run.summary.id)} ${taskTitle(run)} ${o.name}`}
                      onSelect={() => {
                        setPalette(false)
                        void app
                          .answer(
                            run.summary.id,
                            approval.approval_id,
                            o.option_id
                          )
                          .catch((e) => toast.error(String(e)))
                      }}
                    >
                      {o.name} · {headcode(run.summary.id)} ·{" "}
                      {approval.tool_call.title}
                    </CommandItem>
                  ))
              )}
            </CommandGroup>
            <CommandGroup heading="Runs">
              {runs.map((r) => (
                <CommandItem
                  key={r.summary.id}
                  onSelect={() => {
                    setPalette(false)
                    jump(r.summary.id)
                  }}
                >
                  {headcode(r.summary.id)} · {taskTitle(r)} · {activity(r)}
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandGroup heading="Bots">
              {(bots.overview?.jobs ?? []).map((j) => (
                <CommandItem
                  key={j.id}
                  value={`run bot ${j.name} ${j.id}`}
                  disabled={isRunning(j)}
                  onSelect={() => {
                    setPalette(false)
                    void bots.jobAction(j.id, "trigger")
                  }}
                >
                  Run now · {j.name}
                  {isRunning(j) ? " · running" : ""}
                </CommandItem>
              ))}
              <CommandItem
                value="open inbox reports"
                onSelect={() => {
                  setPalette(false)
                  bots.setInboxOpen(true)
                }}
              >
                Open inbox · {bots.inbox.unread} unread
              </CommandItem>
            </CommandGroup>
            <CommandGroup heading="Projects for new tasks">
              {app.projects.map((p) => (
                <CommandItem
                  key={p.id}
                  onSelect={() => {
                    app.setProjectId(p.id)
                    app.setSelectedId(null)
                    setPalette(false)
                    focusComposer()
                  }}
                >
                  {p.name}
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandGroup heading="Navigate">
              {nav.map((n) => (
                <CommandItem
                  key={n.href}
                  onSelect={() => {
                    setPalette(false)
                    router.push(n.href)
                  }}
                >
                  {n.label}
                </CommandItem>
              ))}
              <CommandItem
                onSelect={() => {
                  app.setSelectedId(null)
                  setPalette(false)
                  focusComposer()
                }}
              >
                New task
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
      <InboxSheet />
    </div>
  )
}
