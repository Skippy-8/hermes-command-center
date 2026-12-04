"use client"
import { useState } from "react"
import {
  Check,
  HelpCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  TriangleAlert,
  X,
} from "lucide-react"
import { useBridgeQuery } from "@/lib/use-bridge-query"
import type { AuditReport, SkillInfo } from "@/lib/api"
import { PageError, PageLoading, NoResults } from "@/components/page-feedback"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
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
const icons = {
  pass: Check,
  fail: X,
  warning: TriangleAlert,
  unknown: HelpCircle,
}
export default function AuditPage() {
  const audit = useBridgeQuery<AuditReport>("audit"),
    skills = useBridgeQuery<{
      skills: SkillInfo[]
      errors: { source: string; error: string }[]
    }>("skills")
  const [query, setQuery] = useState(""),
    [source, setSource] = useState("all"),
    [skillId, setSkillId] = useState<string | null>(null)
  const preview = useBridgeQuery<{
    name: string
    source: string
    body: string
    truncated: boolean
  }>(skillId ? `skills/${skillId}` : null)
  const filtered =
    skills.data?.skills.filter(
      (s) =>
        (source === "all" || s.source === source) &&
        `${s.name} ${s.description}`.toLowerCase().includes(query.toLowerCase())
    ) || []
  return (
    <div className="audit-layout">
      <section className="pane">
        <header className="pane-header">
          <ShieldCheck className="size-4" />
          <h1>Privacy & boundaries</h1>
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            disabled={audit.loading}
            onClick={audit.reload}
          >
            <RefreshCw />
            {audit.loading ? "Checking…" : "Run checks"}
          </Button>
        </header>
        <div
          className="activity-scroll"
          tabIndex={0}
          role="region"
          aria-label="Boundary check evidence"
        >
          {audit.loading ? (
            <PageLoading />
          ) : audit.error ? (
            <PageError error={audit.error} retry={audit.reload} />
          ) : (
            audit.data && (
              <>
                <p className="mb-4 text-xs text-muted-foreground">
                  Checked{" "}
                  {new Intl.DateTimeFormat(undefined, {
                    dateStyle: "medium",
                    timeStyle: "medium",
                  }).format(new Date(audit.data.checked_at))}
                </p>
                <ul className="audit-checks">
                  {audit.data.checks.map((c) => {
                    const Icon = icons[c.status]
                    return (
                      <li key={c.id} data-status={c.status}>
                        <div className="flex items-center gap-3">
                          <Icon
                            className="size-4 shrink-0"
                            aria-hidden="true"
                          />
                          <h2 className="font-medium">{c.title}</h2>
                          <Badge className="ml-auto" variant="outline">
                            {c.status === "unknown"
                              ? "Not verified"
                              : c.status === "warning"
                                ? "Warning"
                                : c.status === "pass"
                                  ? "Pass"
                                  : "Fail"}
                          </Badge>
                        </div>
                        <p className="text-sm wrap-break-word whitespace-pre-wrap text-muted-foreground">
                          {c.evidence}
                        </p>
                      </li>
                    )
                  })}
                </ul>
                <p className="state-note mt-4">{audit.data.scope}</p>
              </>
            )
          )}
        </div>
      </section>
      <section className="pane border-l">
        <header className="pane-header">
          <Search className="size-4" />
          <h2>Installed skills</h2>
          <Badge variant="outline">{skills.data?.skills.length ?? "…"}</Badge>
          <Button
            size="icon-sm"
            variant="ghost"
            className="ml-auto"
            aria-label="Refresh installed skills"
            disabled={skills.loading}
            onClick={skills.reload}
          >
            <RefreshCw />
          </Button>
        </header>
        <div className="flex items-end gap-3 border-b p-4">
          <Field className="flex-1">
            <FieldLabel htmlFor="skill-query">Search skills</FieldLabel>
            <Input
              id="skill-query"
              name="skill-query"
              placeholder="Search name or description…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </Field>
          <Field className="w-40">
            <FieldLabel>Source</FieldLabel>
            <Select value={source} onValueChange={(v) => setSource(v ?? "all")}>
              <SelectTrigger aria-label="Skill source" className="w-full">
                <SelectValue>
                  {source === "all"
                    ? "All installed"
                    : source === "claude"
                      ? "Claude"
                      : "Hermes"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all">All installed</SelectItem>
                  <SelectItem value="claude">Claude</SelectItem>
                  <SelectItem value="hermes">Hermes</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </div>
        <div className="catalog-list">
          {skills.loading ? (
            <PageLoading />
          ) : skills.error ? (
            <PageError error={skills.error} retry={skills.reload} />
          ) : filtered.length ? (
            filtered.map((s) => (
              <button
                key={s.id}
                className="skill-row"
                onClick={() => setSkillId(s.id)}
              >
                <div className="flex items-center gap-3">
                  <strong>{s.name}</strong>
                  <Badge className="ml-auto" variant="outline">
                    {s.source}
                  </Badge>
                </div>
                <p className="line-clamp-2 text-muted-foreground">
                  {s.description || "No description provided."}
                </p>
              </button>
            ))
          ) : (
            <NoResults
              title="No matching installed skills"
              description="Try another name or source. Only the configured Claude and Hermes skill roots are listed."
            />
          )}
          {skills.data?.errors.map((e, i) => (
            <p key={i} className="state-note" role="status">
              {e.source}: {e.error}
            </p>
          ))}
        </div>
        <footer className="pane-footer">
          Read-only · ~/.claude/skills and ~/.hermes/skills · No installs or
          edits
        </footer>
      </section>
      <Sheet
        open={!!skillId}
        onOpenChange={(open) => {
          if (!open) setSkillId(null)
        }}
      >
        <SheetContent className="tool-sheet">
          <SheetHeader>
            <SheetTitle>{preview.data?.name || "Skill preview"}</SheetTitle>
            <SheetDescription>
              {preview.data?.source || "Installed skill"} · Read-only SKILL.md
            </SheetDescription>
          </SheetHeader>
          <div className="overflow-auto px-4 pb-4">
            {preview.loading ? (
              <PageLoading />
            ) : preview.error ? (
              <PageError error={preview.error} retry={preview.reload} />
            ) : (
              <>
                <pre className="font-sans text-sm leading-relaxed wrap-break-word whitespace-pre-wrap">
                  {preview.data?.body}
                </pre>
                {preview.data?.truncated && (
                  <p className="state-note mt-4">
                    Preview limited to 20,000 characters.
                  </p>
                )}
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
