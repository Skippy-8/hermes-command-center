"use client"
import { useMemo, useState } from "react"
import {
  Check,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  RotateCcw,
  Zap,
} from "lucide-react"
import { toast } from "sonner"
import { useApp } from "@/components/app-state"
import { useBridgeQuery } from "@/lib/use-bridge-query"
import {
  post,
  type ModelCatalog,
  type ModelChange,
  type PingResult,
  type ToolTestResult,
} from "@/lib/api"
import { PageError, PageLoading, NoResults } from "@/components/page-feedback"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block"
const measured = (v: number | null | undefined, unit = "") =>
  v == null ? "Not reported" : `${v.toLocaleString()}${unit}`
export default function ModelsPage() {
  const app = useApp(),
    catalog = useBridgeQuery<ModelCatalog>("models")
  const [filter, setFilter] = useState(""),
    [page, setPage] = useState(0),
    [selectedId, setSelectedId] = useState("")
  const [busy, setBusy] = useState(""),
    [pings, setPings] = useState<Record<string, PingResult>>({}),
    [test, setTest] = useState<{
      model: string
      result: ToolTestResult
    } | null>(null),
    [tokens, setTokens] = useState("15000"),
    [error, setError] = useState("")
  const lastChange = app.modelChange
  const models = useMemo(
    () =>
      [...(catalog.data?.models || [])].sort(
        (a, b) =>
          Number(b.id === catalog.data?.default) -
            Number(a.id === catalog.data?.default) || a.id.localeCompare(b.id)
      ),
    [catalog.data]
  )
  const filtered = models.filter((m) =>
    `${m.id} ${m.owned_by || ""}`.toLowerCase().includes(filter.toLowerCase())
  )
  const pages = Math.max(1, Math.ceil(filtered.length / 50)),
    currentPage = Math.min(page, pages - 1),
    visible = filtered.slice(currentPage * 50, currentPage * 50 + 50)
  const selected =
    models.find((m) => m.id === selectedId) ||
    models.find((m) => m.id === catalog.data?.default) ||
    models[0]
  const tokenCount = Number(tokens),
    validTokens =
      Number.isInteger(tokenCount) && tokenCount >= 1000 && tokenCount <= 120000
  async function switchDefault(id: string) {
    setBusy(`default:${id}`)
    setError("")
    try {
      const changed = await post<ModelChange>("models/default", {
        model_id: id,
      })
      app.recordModelChange(changed)
      app.setModel(changed.current)
      catalog.reload()
      toast.success("Default model changed", { description: changed.current })
    } catch (e) {
      setError(e instanceof Error ? e.message : "Model switch failed")
      toast.error("Could not change default model")
    } finally {
      setBusy("")
    }
  }
  async function ping(id: string) {
    setBusy(`ping:${id}`)
    setError("")
    try {
      const result = await post<PingResult>("models/ping", { model_id: id })
      setPings((old) => ({ ...old, [id]: result }))
      if (!result.ok)
        toast.error("Model ping failed", { description: result.error })
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ping failed")
    } finally {
      setBusy("")
    }
  }
  async function runTest(e: React.FormEvent) {
    e.preventDefault()
    if (!selected || !validTokens || busy) return
    setBusy("test")
    setError("")
    setTest(null)
    const model = selected.id
    try {
      const result = await post<ToolTestResult>("models/tool-test", {
        model_id: model,
        target_tokens: tokenCount,
      })
      setTest({ model, result })
      toast(result.passed ? "Tool-call test passed" : "Tool-call test failed", {
        description: model,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tool-call test failed")
    } finally {
      setBusy("")
    }
  }
  return (
    <div className="models-layout">
      <section className="pane">
        <header className="pane-header">
          <h1>Models</h1>
          <Badge variant="outline">
            {catalog.data?.models.length ?? "…"} routed
          </Badge>
          <Button
            className="ml-auto"
            size="sm"
            variant="ghost"
            disabled={catalog.loading || !!busy}
            onClick={catalog.reload}
          >
            <RefreshCw />
            Refresh
          </Button>
        </header>
        <div className="border-b p-4">
          <Field>
            <FieldLabel htmlFor="model-filter">Find a model</FieldLabel>
            <Input
              id="model-filter"
              name="model-filter"
              placeholder="Search model or provider…"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value)
                setPage(0)
              }}
            />
          </Field>
        </div>
        {catalog.loading ? (
          <PageLoading />
        ) : catalog.error ? (
          <PageError error={catalog.error} retry={catalog.reload} />
        ) : (
          <>
            <div className="catalog-list">
              {visible.length ? (
                <table className="data-table model-table">
                  <thead>
                    <tr>
                      <th>Model</th>
                      <th className="numeric">Context</th>
                      <th className="numeric">Ping</th>
                      <th>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((m) => (
                      <tr key={m.id} data-selected={selected?.id === m.id}>
                        <td>
                          <button
                            className="model-select"
                            aria-pressed={selected?.id === m.id}
                            onClick={() => setSelectedId(m.id)}
                          >
                            <span className="truncate font-mono">{m.id}</span>
                            <span className="text-xs text-muted-foreground">
                              {m.owned_by || "Provider not reported"}
                              {m.id === catalog.data?.default
                                ? " · Default"
                                : ""}
                            </span>
                          </button>
                        </td>
                        <td className="numeric">
                          {measured(m.context_length)}
                        </td>
                        <td className="numeric">
                          {pings[m.id]
                            ? pings[m.id].ok
                              ? measured(pings[m.id].latency_ms, " ms")
                              : "Failed"
                            : "—"}
                        </td>
                        <td>
                          <div className="flex justify-end gap-2">
                            <Button
                              size="xs"
                              variant="ghost"
                              disabled={!!busy}
                              onClick={() => void ping(m.id)}
                              aria-label={`Ping ${m.id}`}
                            >
                              {busy === `ping:${m.id}` ? <Spinner /> : <Zap />}
                              Ping
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={
                                !!busy || m.id === catalog.data?.default
                              }
                              onClick={() => void switchDefault(m.id)}
                              aria-label={`Set default: ${m.id}`}
                            >
                              {busy === `default:${m.id}` ? (
                                <Spinner />
                              ) : m.id === catalog.data?.default ? (
                                <Check />
                              ) : null}
                              {m.id === catalog.data?.default
                                ? "Default"
                                : "Set default"}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <NoResults
                  title="No matching models"
                  description="Try another model or provider name."
                />
              )}
            </div>
            <footer className="pane-footer">
              <span>
                {filtered.length.toLocaleString()} matches · Page{" "}
                {currentPage + 1} of {pages}
              </span>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Previous model page"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Next model page"
                disabled={currentPage === pages - 1}
                onClick={() => setPage(currentPage + 1)}
              >
                <ChevronRight />
              </Button>
            </footer>
          </>
        )}
        {lastChange && (
          <div className="model-change">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Last change:{" "}
                <code>
                  {lastChange.previous || "Unset"} → {lastChange.current}
                </code>
              </span>
              <Button
                size="xs"
                variant="outline"
                disabled={
                  !!busy ||
                  !lastChange.previous ||
                  catalog.data?.default !== lastChange.current
                }
                onClick={() =>
                  lastChange.previous && void switchDefault(lastChange.previous)
                }
              >
                <RotateCcw />
                Restore previous
              </Button>
            </div>
            <p className="mt-2 text-xs wrap-break-word text-muted-foreground">
              Backup: {lastChange.backup_path}
            </p>
          </div>
        )}
      </section>
      <section className="pane border-l">
        <header className="pane-header">
          <h2>Long-context tool test</h2>
        </header>
        <div className="activity-scroll">
          <p className="mb-5 text-sm text-muted-foreground">
            Tests whether a model finds one critical log entry and calls the
            correct tool with valid arguments. Ping and test actions make real
            model requests only when you run them.
          </p>
          <form onSubmit={runTest}>
            <FieldGroup>
              <Field>
                <FieldLabel>Selected model</FieldLabel>
                <code className="text-sm break-all">
                  {selected?.id || "Select a model in the list"}
                </code>
                <FieldDescription>
                  Choose a model row to test it. This does not change Hermes’
                  default.
                </FieldDescription>
              </Field>
              <Field data-invalid={!validTokens}>
                <FieldLabel htmlFor="target-tokens">
                  Approximate prompt tokens
                </FieldLabel>
                <Input
                  id="target-tokens"
                  name="target-tokens"
                  type="number"
                  min={1000}
                  max={120000}
                  step={1000}
                  value={tokens}
                  onChange={(e) => setTokens(e.target.value)}
                  aria-invalid={!validTokens}
                />
                <FieldDescription>
                  {validTokens
                    ? "Default: about 15,000 tokens. Actual billed usage is reported below."
                    : "Enter a whole number from 1,000 to 120,000."}
                </FieldDescription>
              </Field>
              <Button
                type="submit"
                disabled={
                  !selected || !validTokens || !!busy || catalog.loading
                }
              >
                {busy === "test" ? <Spinner /> : <Zap />}
                {busy === "test" ? "Testing model…" : "Run tool-call test"}
              </Button>
            </FieldGroup>
          </form>
          {error && (
            <p className="state-note mt-4 wrap-break-word" role="alert">
              {error}
            </p>
          )}
          {test && (
            <section
              className="test-results"
              aria-label="Tool-call test results"
            >
              <div className="flex items-center gap-3">
                <h3 className="font-medium">
                  {test.result.passed ? "Passed" : "Failed"}
                </h3>
                <Badge variant="outline">
                  {test.result.passed
                    ? "All checks passed"
                    : "Review failed checks"}
                </Badge>
              </div>
              <code className="mt-2 block text-xs break-all text-muted-foreground">
                {test.model}
              </code>
              <dl className="measurement-list">
                <dt>Prompt tokens</dt>
                <dd>{measured(test.result.prompt_tokens)}</dd>
                <dt>Completion tokens</dt>
                <dd>{measured(test.result.completion_tokens)}</dd>
                <dt>Time to first byte</dt>
                <dd>{measured(test.result.ttfb_ms, " ms")}</dd>
                <dt>Total time</dt>
                <dd>{measured(test.result.total_ms, " ms")}</dd>
                <dt>Finish reason</dt>
                <dd>{test.result.finish_reason || "Not reported"}</dd>
              </dl>
              <ul className="check-list">
                {Object.entries(test.result.checks).map(([name, passed]) => (
                  <li key={name}>
                    <span>{name.replaceAll("_", " ")}</span>
                    <strong>{passed ? "Pass" : "Fail"}</strong>
                  </li>
                ))}
              </ul>
              <h4 className="mt-5 mb-2 font-medium">Tool arguments</h4>
              <CodeBlock size="sm">
                <CodeBlockContent wrap>
                  {typeof test.result.tool_arguments === "string"
                    ? test.result.tool_arguments
                    : JSON.stringify(test.result.tool_arguments, null, 2)}
                </CodeBlockContent>
              </CodeBlock>
              {test.result.text && (
                <p className="mt-3 wrap-break-word whitespace-pre-wrap">
                  {test.result.text}
                </p>
              )}
            </section>
          )}
          {!test && busy !== "test" && (
            <p className="mt-5 text-xs text-muted-foreground">
              No result yet. A test sends a synthetic log to the selected model;
              it does not run Hermes tools.
            </p>
          )}
        </div>
      </section>
    </div>
  )
}
