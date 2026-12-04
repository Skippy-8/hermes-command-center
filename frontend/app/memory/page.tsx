"use client"
import { matchProject } from "@/lib/project-matching"
import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, BookOpen, RefreshCw, Search, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { useApp } from "@/components/app-state"
import {
  get,
  post,
  type Handoff,
  type MemoryProject,
  type MemoryHit,
} from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet"

function draftFor(h: Handoff) {
  return `Resume work in ${h.project}. Review this handoff context before acting.\n\n${h.summary || ""}\n\nOpen questions:\n${h.open_questions.map((q) => `- ${q}`).join("\n")}\n\nNext steps:\n${h.next_steps.map((q) => `- ${q}`).join("\n")}`
}
function Snippet({ value }: { value: string }) {
  const decode = (s: string) => {
    const el = document.createElement("textarea")
    el.innerHTML = s
    return el.value
  }
  return (
    <>
      {
        value
          .split(/(<mark>|<\/mark>)/i)
          .reduce<{ marked: boolean; parts: React.ReactNode[] }>(
            (acc, s, i) => {
              if (s.toLowerCase() === "<mark>") acc.marked = true
              else if (s.toLowerCase() === "</mark>") acc.marked = false
              else
                acc.parts.push(
                  acc.marked ? <mark key={i}>{decode(s)}</mark> : decode(s)
                )
              return acc
            },
            { marked: false, parts: [] }
          ).parts
      }
    </>
  )
}
export default function MemoryPage() {
  const app = useApp(),
    router = useRouter()
  const [handoffs, setHandoffs] = useState<Handoff[]>([]),
    [projects, setProjects] = useState<MemoryProject[]>([])
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [partial, setPartial] = useState(0)
  const [scope, setScope] = useState("all"),
    [query, setQuery] = useState(""),
    [hits, setHits] = useState<MemoryHit[]>([]),
    [searching, setSearching] = useState(false),
    [searched, setSearched] = useState(false),
    [searchError, setSearchError] = useState("")
  const [preview, setPreview] = useState<{
      title: string
      body: string
      path: string
    } | null>(null),
    [reading, setReading] = useState(false)
  const [selection, setSelection] = useState<Handoff | null>(null),
    [destination, setDestination] = useState(""),
    [cancel, setCancel] = useState<Handoff | null>(null),
    [busy, setBusy] = useState(false)
  const previewSeq = useRef(0)
  const searchSeq = useRef(0)
  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const [h, p] = await Promise.all([
        get<{ handoffs: Handoff[]; errors: unknown[] }>("memory/handoffs"),
        get<{ projects: MemoryProject[] }>("memory/projects"),
      ])
      setHandoffs(h.handoffs)
      setPartial(h.errors.length)
      setProjects(p.projects)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Memory unavailable")
    } finally {
      setLoading(false)
    }
  }, [])
  // Initial synchronization with the external memory service.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])
  async function search(e: React.FormEvent) {
    e.preventDefault()
    if (!query.trim()) return
    const seq = ++searchSeq.current
    setSearching(true)
    setSearchError("")
    try {
      const selected = projects[Number(scope)]
      const envelope = await post<{
        result: { hits?: MemoryHit[]; global_hits?: MemoryHit[] }
      }>(
        "memory/query",
        scope === "all"
          ? { query, global: true, limit: 20 }
          : {
              query,
              scopes: [
                {
                  workspace: selected.workspace_name,
                  project: selected.project_name,
                },
              ],
              limit: 20,
            }
      )
      const res = envelope.result
      if (seq === searchSeq.current) {
        setHits(
          (res.global_hits ?? res.hits ?? []).map((h) => ({
            ...h,
            workspace_name: h.workspace_name ?? selected?.workspace_name,
            project_name: h.project_name ?? selected?.project_name,
          }))
        )
        setSearched(true)
      }
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : "Search failed")
    } finally {
      setSearching(false)
    }
  }
  async function read(hit: MemoryHit) {
    const seq = ++previewSeq.current
    setReading(true)
    setPreview(null)
    const selected = projects[Number(scope)]
    try {
      const p = await post<{
        result: { title: string; body: string; path: string }
      }>("memory/page", {
        path: hit.path,
        workspace: hit.workspace_name ?? selected?.workspace_name,
        project: hit.project_name ?? selected?.project_name,
      })
      if (seq === previewSeq.current) setPreview(p.result)
    } catch (e) {
      toast.error(String(e))
    } finally {
      if (seq === previewSeq.current) setReading(false)
    }
  }
  async function accept() {
    if (!selection || !destination) return
    setBusy(true)
    const draft = draftFor(selection)
    try {
      // Write recovery context before the consuming API call. A storage failure prevents consumption.
      localStorage.setItem(
        "hermes-handoff-recovery",
        JSON.stringify({
          handoffId: selection.id,
          text: draft,
          projectId: destination,
          previousDraft: app.draft,
          previousProjectId: app.projectId,
          preparedAt: new Date().toISOString(),
        })
      )
      await post(`memory/handoffs/${encodeURIComponent(selection.id)}/accept`, {
        workspace: selection.workspace,
        project: selection.project,
      })
      app.setSelectedId(null)
      app.setProjectId(destination)
      app.setDraft(draft)
      sessionStorage.setItem(
        "hermes-draft",
        JSON.stringify({ text: draft, projectId: destination })
      )
      toast.success("Handoff accepted · draft ready")
      setHandoffs((old) => old.filter((h) => h.id !== selection.id))
      setSelection(null)
      router.push("/")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not prepare handoff")
    } finally {
      setBusy(false)
    }
  }
  async function cancelHandoff() {
    if (!cancel) return
    setBusy(true)
    try {
      await post(`memory/handoffs/${encodeURIComponent(cancel.id)}/cancel`, {
        workspace: cancel.workspace,
        project: cancel.project,
      })
      setHandoffs((old) => old.filter((h) => h.id !== cancel.id))
      setCancel(null)
      toast.success("Handoff cancelled")
    } catch (e) {
      toast.error(String(e))
    } finally {
      setBusy(false)
    }
  }
  function recover(previous = false) {
    try {
      const saved = JSON.parse(
        localStorage.getItem("hermes-handoff-recovery") || "null"
      )
      if (!saved) {
        toast.info("No saved handoff draft")
        return
      }
      const text = previous ? saved.previousDraft : saved.text
      const projectId = previous ? saved.previousProjectId : saved.projectId
      if (!text) {
        toast.info("No previous draft saved")
        return
      }
      if (app.draft && app.draft !== text) {
        toast.info(
          "Keep or clear your current composer draft before recovering another"
        )
        return
      }
      app.setDraft(text)
      app.setProjectId(projectId)
      app.setSelectedId(null)
      router.push("/")
      toast.success("Draft recovered")
    } catch {
      toast.error("Could not read draft recovery")
    }
  }
  return (
    <div className="memory-layout">
      <section className="pane">
        <header className="pane-header">
          <h1>Memory & Handoffs</h1>
          <Badge variant="outline">{handoffs.length} open</Badge>
          <Button
            className="ml-auto"
            size="icon-sm"
            variant="ghost"
            aria-label="Refresh handoffs"
            disabled={loading}
            onClick={() => void load()}
          >
            <RefreshCw />
          </Button>
        </header>
        <div className="activity-scroll">
          <div className="mb-4 flex gap-2">
            <Button size="xs" variant="ghost" onClick={() => recover()}>
              Recover handoff draft
            </Button>
            <Button size="xs" variant="ghost" onClick={() => recover(true)}>
              Recover replaced draft
            </Button>
          </div>
          {error ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Memory unavailable</EmptyTitle>
                <EmptyDescription>{error}</EmptyDescription>
              </EmptyHeader>
              <Button variant="outline" onClick={() => void load()}>
                Retry
              </Button>
            </Empty>
          ) : loading ? (
            <div className="flex flex-col gap-4">
              <Skeleton className="h-28" />
              <Skeleton className="h-28" />
            </div>
          ) : handoffs.length ? (
            handoffs.map((h) => {
              const folder = matchProject(h.cwd, app.projects)
              return (
                <article
                  className="handoff-row"
                  key={`${h.workspace}/${h.project}/${h.id}`}
                >
                  <div className="flex items-center gap-3">
                    <h2 className="font-medium">{h.project}</h2>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {h.from_agent || "Agent"} ·{" "}
                      {new Intl.DateTimeFormat(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      }).format(new Date(h.created_at))}
                    </span>
                  </div>
                  <p className="line-clamp-3 whitespace-pre-wrap">
                    {h.summary || "No summary provided."}
                  </p>
                  <div className="flex gap-3 text-xs text-muted-foreground">
                    <span>{h.open_questions.length} open questions</span>
                    <code className="truncate">
                      {folder?.path || "No allowlisted folder matched"}
                    </code>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelection(h)
                        setDestination(folder?.id || "")
                      }}
                    >
                      Review & draft
                      <ArrowRight />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Cancel handoff for ${h.project}`}
                      onClick={() => setCancel(h)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </article>
              )
            })
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No open handoffs</EmptyTitle>
                <EmptyDescription>
                  Pending work from your memory projects will appear here.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {partial > 0 && (
            <p className="state-note" role="status">
              {partial} projects could not be checked. Refresh to retry.
            </p>
          )}
        </div>
      </section>
      <section className="pane border-l">
        <header className="pane-header">
          <h2>Search memory</h2>
        </header>
        <form onSubmit={search} className="border-b p-4">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="memory-query">Search knowledge</FieldLabel>
              <div className="flex gap-2">
                <Input
                  id="memory-query"
                  name="query"
                  placeholder="Find a decision, rule or gotcha…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <Button type="submit" disabled={searching || !query.trim()}>
                  {searching ? <Spinner /> : <Search />}Search
                </Button>
              </div>
            </Field>
            <Field orientation="horizontal">
              <FieldLabel>Scope</FieldLabel>
              <Select
                value={scope}
                onValueChange={(v) => {
                  searchSeq.current++
                  setScope(v ?? "all")
                  setHits([])
                  setSearched(false)
                  setPreview(null)
                  previewSeq.current++
                }}
              >
                <SelectTrigger
                  aria-label="Memory search scope"
                  className="w-full"
                >
                  <SelectValue>
                    {scope === "all"
                      ? "All projects"
                      : projects[Number(scope)]?.project_name}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="all">All projects</SelectItem>
                    {projects.map((p, i) => (
                      <SelectItem
                        key={`${p.workspace_name}/${p.project_name}`}
                        value={String(i)}
                      >
                        {p.workspace_name} / {p.project_name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </FieldGroup>
        </form>
        <div className="memory-results">
          {searchError && (
            <p role="alert" className="state-note">
              {searchError}
            </p>
          )}
          {hits.map((h, i) => (
            <button
              className="memory-hit"
              key={`${h.path}-${i}`}
              onClick={() => void read(h)}
            >
              <strong>{h.title || h.path}</strong>
              <code className="text-xs text-muted-foreground">
                {h.project_name ? `${h.project_name} / ` : ""}
                {h.path}
              </code>
              <span className="line-clamp-3 text-sm text-muted-foreground">
                <Snippet value={h.snippet} />
              </span>
            </button>
          ))}
          {!hits.length && (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>
                  {searched ? "No matching pages" : "Find project knowledge"}
                </EmptyTitle>
                <EmptyDescription>
                  {searched
                    ? "Try another phrase or search all projects."
                    : "Search a single project or your full memory library."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
        <section className="memory-preview" aria-label="Page preview">
          <header className="pane-header">
            <BookOpen className="size-4" />
            <h3>{preview?.title || "Page preview"}</h3>
          </header>
          {reading ? (
            <Skeleton className="m-4 h-24" />
          ) : preview ? (
            <div className="overflow-auto p-4">
              <code className="text-xs text-muted-foreground">
                {preview.path}
              </code>
              <p className="mt-4 text-sm leading-relaxed wrap-break-word whitespace-pre-wrap">
                {preview.body}
              </p>
            </div>
          ) : (
            <p className="p-4 text-sm text-muted-foreground">
              Select a search result to read its source.
            </p>
          )}
        </section>
      </section>
      <Sheet
        open={!!selection}
        onOpenChange={(open) => {
          if (!open && !busy) setSelection(null)
        }}
      >
        <SheetContent className="tool-sheet">
          <SheetHeader>
            <SheetTitle>Prepare handoff draft</SheetTitle>
            <SheetDescription>
              Accepting consumes this handoff. The prepared prompt is saved for
              recovery and is never sent automatically.
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-4 overflow-auto px-4">
            <FieldGroup>
              <Field>
                <FieldLabel>Destination project</FieldLabel>
                <Select
                  value={destination || null}
                  onValueChange={(v) => setDestination(v ?? "")}
                >
                  <SelectTrigger
                    aria-label="Handoff destination"
                    className="w-full"
                  >
                    <SelectValue>
                      {app.projects.find((p) => p.id === destination)?.name ||
                        "Choose an allowlisted project"}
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
              </Field>
            </FieldGroup>
            {app.draft && (
              <p className="state-note">
                Your existing draft will be replaced. A recovery copy of both
                drafts will be saved on this device.
              </p>
            )}
            <pre className="font-sans text-sm wrap-break-word whitespace-pre-wrap">
              {selection ? draftFor(selection) : ""}
            </pre>
            <Button
              disabled={busy || !destination}
              onClick={() => void accept()}
            >
              {busy && <Spinner />}Accept & prepare draft
            </Button>
          </div>
        </SheetContent>
      </Sheet>
      <AlertDialog
        open={!!cancel}
        onOpenChange={(open) => {
          if (!open && !busy) setCancel(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this handoff?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the pending handoff for {cancel?.project}. Its
              project knowledge remains available in memory.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep handoff</AlertDialogCancel>
            <Button disabled={busy} onClick={() => void cancelHandoff()}>
              {busy && <Spinner />}Cancel handoff
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
