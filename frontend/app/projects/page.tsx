"use client"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, BookOpen, RefreshCw, Archive, Download } from "lucide-react"
import { useApp } from "@/components/app-state"
import { useBridgeQuery } from "@/lib/use-bridge-query"
import type {
  Handoff,
  MemoryProject,
  SessionRecord,
  SessionMessage,
  ClaudeArchiveScan,
  ClaudeArchiveSession,
  ClaudeArchiveMessage,
} from "@/lib/api"
import { matchProject } from "@/lib/project-matching"
import { PageError, PageLoading, NoResults } from "@/components/page-feedback"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Field, FieldLabel } from "@/components/ui/field"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
const number = (n: number | null | undefined) =>
  n == null ? "Not reported" : n.toLocaleString()
const date = (n: number | null) =>
  n
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(n * 1000))
    : "Not reported"
export default function ProjectsPage() {
  const app = useApp(),
    router = useRouter()
  const [projectId, setProjectId] = useState(""),
    [search, setSearch] = useState(""),
    [sessionId, setSessionId] = useState<string | null>(null),
    [memoryOverride, setMemoryOverride] = useState(""),
    [archiveOpen, setArchiveOpen] = useState(false),
    [archiveSessionId, setArchiveSessionId] = useState<string | null>(null),
    [archiveBusy, setArchiveBusy] = useState(false),
    [archiveMessage, setArchiveMessage] = useState("")
  const selected =
    app.projects.find((p) => p.id === projectId) ||
    app.projects.find((p) => p.id === app.projectId) ||
    app.projects[0]
  const sessions = useBridgeQuery<{
    sessions: SessionRecord[]
    hidden_by_privacy: number
    open_mode: string
  }>(selected ? `state/sessions?project_id=${selected.id}&limit=100` : null)
  const memory = useBridgeQuery<{ projects: MemoryProject[] }>(
    "memory/projects"
  )
  const handoffs = useBridgeQuery<{ handoffs: Handoff[] }>("memory/handoffs")
  const history = useBridgeQuery<{
    session: SessionRecord
    messages: SessionMessage[]
    open_mode: string
  }>(
    sessionId
      ? `state/sessions/${encodeURIComponent(sessionId)}/messages?limit=500`
      : null
  )
  const archive = useBridgeQuery<ClaudeArchiveScan>("archive/claude-code/scan")
  const imported = useBridgeQuery<{ sessions: ClaudeArchiveSession[] }>("archive/claude-code/sessions")
  const archiveHistory = useBridgeQuery<ClaudeArchiveSession & { messages: ClaudeArchiveMessage[] }>(
    archiveSessionId ? `archive/claude-code/sessions/${archiveSessionId}` : null
  )
  const items = app.projects.filter((p) =>
    `${p.name} ${p.path}`.toLowerCase().includes(search.toLowerCase())
  )
  const matchedHandoff = handoffs.data?.handoffs.find(
    (h) => matchProject(h.cwd, app.projects)?.id === selected?.id
  )
  const matchedMemory = memory.data?.projects.find(
    (m) =>
      m.project_name === selected?.name ||
      (matchedHandoff &&
        m.workspace_name === matchedHandoff.workspace &&
        m.project_name === matchedHandoff.project)
  )
  const memoryProject =
    memory.data?.projects.find(
      (m) => `${m.workspace_name}/${m.project_name}` === memoryOverride
    ) || matchedMemory
  function dispatch() {
    if (!selected) return
    app.setProjectId(selected.id)
    app.setSelectedId(null)
    router.push("/")
  }
  async function importArchive() {
    setArchiveBusy(true)
    setArchiveMessage("")
    try {
      const response = await fetch("/api/bridge/archive/claude-code/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      if (!response.ok) throw new Error(`Import failed (${response.status})`)
      const result = (await response.json()) as { imported: number; sessions: number }
      setArchiveMessage(`Imported ${result.imported} sessions. ${result.sessions} total stored.`)
      archive.reload()
    } catch (e) {
      setArchiveMessage(e instanceof Error ? e.message : "Import failed")
    } finally {
      setArchiveBusy(false)
    }
  }
  return (
    <div className="catalog-layout">
      <section className="catalog-sidebar">
        <header className="pane-header">
          <h1>Projects</h1>
          <Badge variant="outline">{app.projects.length}</Badge>
        </header>
        <div className="p-4">
          <Field>
            <FieldLabel htmlFor="project-filter">Find a project</FieldLabel>
            <Input
              id="project-filter"
              name="project-filter"
              placeholder="Search allowlisted folders…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </Field>
        </div>
        <div className="catalog-list">
          {app.loading ? (
            <PageLoading />
          ) : app.error ? (
            <PageError error={app.error} retry={() => void app.refresh()} />
          ) : items.length ? (
            items.map((p) => (
              <button
                key={p.id}
                className="catalog-row"
                aria-pressed={selected?.id === p.id}
                onClick={() => {
                  setProjectId(p.id)
                  setMemoryOverride("")
                }}
              >
                <strong>{p.name}</strong>
                <code>{p.path}</code>
              </button>
            ))
          ) : (
            <NoResults
              title="No matching projects"
              description="Projects come only from the configured allowlist. Try another name."
            />
          )}
        </div>
      </section>
      <section className="pane">
        <header className="pane-header">
          <h2>{selected?.name || "Project details"}</h2>
          <code className="truncate text-xs text-muted-foreground">
            {selected?.path}
          </code>
          <Button
            className="ml-auto"
            size="sm"
            onClick={dispatch}
            disabled={!selected}
          >
            New task here
            <ArrowRight />
          </Button>
          <Button size="sm" variant="outline" onClick={() => setArchiveOpen(true)}>
            <Archive />
            Claude archive
          </Button>
        </header>
        <div className="project-memory">
          <div className="flex items-center gap-3">
            <BookOpen className="size-4" />
            <span>Memory pages</span>
            <strong className="font-mono tabular-nums">
              {memory.loading
                ? "Loading…"
                : memoryProject
                  ? number(memoryProject.page_count)
                  : "Unmapped"}
            </strong>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Refresh project memory counts"
              disabled={memory.loading}
              onClick={memory.reload}
            >
              <RefreshCw />
            </Button>
          </div>
          <Field orientation="horizontal">
            <FieldLabel className="text-xs">Memory project</FieldLabel>
            <Select
              value={
                memoryProject
                  ? `${memoryProject.workspace_name}/${memoryProject.project_name}`
                  : null
              }
              onValueChange={(v) => setMemoryOverride(v ?? "")}
            >
              <SelectTrigger
                aria-label="Associated memory project"
                className="max-w-80"
              >
                <SelectValue>
                  {memoryProject
                    ? `${memoryProject.workspace_name} / ${memoryProject.project_name}`
                    : "Choose association for this view"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {memory.data?.projects.map((p) => (
                    <SelectItem
                      key={`${p.workspace_name}/${p.project_name}`}
                      value={`${p.workspace_name}/${p.project_name}`}
                    >
                      {p.workspace_name} / {p.project_name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          {memory.error && (
            <p role="status">Memory counts unavailable: {memory.error}</p>
          )}
          <p className="text-xs text-muted-foreground">
            {matchedMemory && !memoryOverride
              ? "Matched by project name or handoff destination."
              : "Choose a memory project when its name differs from the folder. This association applies to this view."}
          </p>
        </div>
        <div className="project-memory">
          <div className="flex items-center gap-3">
            <Archive className="size-4" />
            <span>Claude Code archive</span>
            <strong className="font-mono tabular-nums">
              {archive.loading ? "Scanning…" : `${archive.data?.count ?? 0} sessions found`}
            </strong>
            {!!archive.data?.imported_count && (
              <Badge variant="outline">{archive.data.imported_count} imported</Badge>
            )}
            <Button size="icon-xs" variant="ghost" aria-label="Rescan Claude Code archive" onClick={archive.reload}>
              <RefreshCw />
            </Button>
            <Button size="sm" className="ml-auto" onClick={() => setArchiveOpen(true)} disabled={!archive.data?.count || archive.loading}>
              <Download />
              Review import
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Local JSONL sessions are copied into Hermes’ separate archive index. Source files and native state.db are untouched.
          </p>
        </div>
        <div className="pane-header">
          <h3>Recent Hermes sessions</h3>
          <span className="text-xs text-muted-foreground">
            Latest 100 · read-only history
          </span>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Refresh session history"
            onClick={sessions.reload}
            disabled={sessions.loading}
          >
            <RefreshCw />
          </Button>
        </div>
        <div className="catalog-list">
          {sessions.loading ? (
            <PageLoading />
          ) : sessions.error ? (
            <PageError error={sessions.error} retry={sessions.reload} />
          ) : sessions.data?.sessions.length ? (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Last active</th>
                  <th className="numeric">Messages</th>
                  <th className="numeric">Tokens in / out</th>
                </tr>
              </thead>
              <tbody>
                {sessions.data.sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <button
                        className="text-left underline-offset-4 hover:underline"
                        onClick={() => setSessionId(s.id)}
                      >
                        <strong className="block max-w-96 truncate">
                          {s.title || s.display_name || "Untitled session"}
                        </strong>
                        <span className="text-xs text-muted-foreground">
                          {s.model || "Model not reported"}
                          {s.git_branch ? ` · ${s.git_branch}` : ""}
                        </span>
                      </button>
                    </td>
                    <td>{date(s.last_activity_at || s.started_at)}</td>
                    <td className="numeric">{number(s.message_count)}</td>
                    <td className="numeric">
                      {number(s.input_tokens)} / {number(s.output_tokens)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <NoResults
              title="No sessions in this project"
              description="Start a new task here. Existing Hermes sessions will appear when available."
            />
          )}
        </div>
        <div className="pane-header">
          <h3>Imported Claude Code sessions</h3>
          <span className="text-xs text-muted-foreground">Separate archive index · read-only</span>
          <Button size="icon-xs" variant="ghost" aria-label="Refresh imported Claude Code sessions" onClick={imported.reload} disabled={imported.loading}>
            <RefreshCw />
          </Button>
        </div>
        <div className="catalog-list">
          {imported.loading ? <PageLoading /> : imported.error ? <PageError error={imported.error} retry={imported.reload} /> : imported.data?.sessions.length ? (
            imported.data.sessions.slice(0, 100).map((s) => (
              <button key={s.archive_id} className="catalog-row text-left" onClick={() => setArchiveSessionId(s.archive_id)}>
                <strong>{s.title || s.session_id}</strong>
                <code>{s.project_path || "Project path hidden"} · {s.message_count} messages · {s.model || "Model not reported"}</code>
              </button>
            ))
          ) : <NoResults title="No imported sessions" description="Review the Claude archive scan above and import the available history." />}
        </div>
        <footer className="pane-footer">
          <span>{sessions.data?.open_mode || "Read-only inspector"}</span>
          {!!sessions.data?.hidden_by_privacy && (
            <span>
              {sessions.data.hidden_by_privacy} sessions hidden by privacy
              boundary
            </span>
          )}
        </footer>
      </section>
      <Sheet
        open={!!sessionId}
        onOpenChange={(open) => {
          if (!open) setSessionId(null)
        }}
      >
        <SheetContent className="tool-sheet">
          <SheetHeader>
            <SheetTitle>
              {history.data?.session.title || "Session history"}
            </SheetTitle>
            <SheetDescription>
              {sessionId} · Read-only · Latest request includes up to 500
              messages
            </SheetDescription>
          </SheetHeader>
          <div className="overflow-auto px-4 pb-4">
            {history.loading ? (
              <PageLoading />
            ) : history.error ? (
              <PageError error={history.error} retry={history.reload} />
            ) : history.data?.messages.length ? (
              history.data.messages.map((m) => (
                <article key={m.id} className="history-message">
                  <h3 className="font-medium">
                    {m.role}
                    {m.tool_name ? ` · ${m.tool_name}` : ""}
                  </h3>
                  <p className="text-sm leading-relaxed wrap-break-word whitespace-pre-wrap">
                    {m.content || "No text content"}
                  </p>
                  {m.reasoning && (
                    <details className="reasoning">
                      <summary>Reasoning</summary>
                      <p className="whitespace-pre-wrap">{m.reasoning}</p>
                    </details>
                  )}
                  {m.tool_calls && (
                    <CodeBlock size="sm">
                      <CodeBlockContent wrap>{m.tool_calls}</CodeBlockContent>
                    </CodeBlock>
                  )}
                </article>
              ))
            ) : (
              <NoResults
                title="No messages available"
                description="This session has no visible messages."
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
      <Sheet open={!!archiveSessionId} onOpenChange={(open) => { if (!open) setArchiveSessionId(null) }}>
        <SheetContent className="tool-sheet">
          <SheetHeader>
            <SheetTitle>{archiveHistory.data?.title || "Imported Claude Code session"}</SheetTitle>
            <SheetDescription>Claude Code archive · Read-only · Source JSONL remains unchanged</SheetDescription>
          </SheetHeader>
          <div className="overflow-auto px-4 pb-4">
            {archiveHistory.loading ? <PageLoading /> : archiveHistory.error ? <PageError error={archiveHistory.error} retry={archiveHistory.reload} /> : archiveHistory.data?.messages.length ? archiveHistory.data.messages.map((m) => (
              <article key={m.id} className="history-message">
                <h3 className="font-medium">{m.role}{m.model ? ` · ${m.model}` : ""}</h3>
                <p className="text-sm leading-relaxed wrap-break-word whitespace-pre-wrap">{m.content}</p>
              </article>
            )) : <NoResults title="No messages available" description="This archived session contains no readable message content." />}
          </div>
        </SheetContent>
      </Sheet>
      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Import Claude Code history</DialogTitle>
            <DialogDescription>
              Hermes found {archive.data?.count ?? 0} local JSONL sessions under <code>{archive.data?.source || "~/.claude/projects"}</code>. Copying them leaves the source files and native state.db untouched.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-80 overflow-auto rounded-md border">
            {archive.data?.sessions.slice(0, 100).map((s) => (
              <div key={s.archive_id} className="flex items-center justify-between border-b px-3 py-2 text-sm last:border-0">
                <div className="min-w-0">
                  <strong className="block truncate">{s.title || s.session_id}</strong>
                  <span className="text-xs text-muted-foreground">{s.project_path || "Project path hidden"} · {s.message_count} messages</span>
                </div>
                {s.imported && <Badge variant="outline">Imported</Badge>}
              </div>
            ))}
          </div>
          {archive.data && archive.data.count > 100 && <p className="text-xs text-muted-foreground">Showing the first 100 of {archive.data.count}; import includes all.</p>}
          {archiveMessage && <p role="status" className="text-sm">{archiveMessage}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setArchiveOpen(false)}>Close</Button>
            <Button onClick={() => void importArchive()} disabled={archiveBusy || !archive.data?.count}>
              {archiveBusy ? "Importing…" : "Import all sessions"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
