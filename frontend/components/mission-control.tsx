"use client"
import { useEffect, useState } from "react"
import {
  Check,
  ChevronRight,
  Clock,
  ShieldAlert,
  Terminal,
  Send,
  X,
  Brain,
  Radio,
} from "lucide-react"
import { useApp } from "./app-state"
import {
  activity,
  approvals,
  terminal,
  type Approval,
  type Tool,
} from "@/lib/run-state"
import { headcode } from "@/lib/headcode"
import { Button } from "./ui/button"
import { Badge } from "./ui/badge"
import { Kbd } from "./ui/kbd"
import { Spinner } from "./ui/spinner"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyMedia,
} from "./ui/empty"
import {
  InputGroup,
  InputGroupTextarea,
  InputGroupAddon,
  InputGroupButton,
} from "./ui/input-group"
import { Field, FieldGroup, FieldLabel } from "./ui/field"
import { Message, MessageContent } from "./ui/message"
import { Bubble, BubbleContent } from "./ui/bubble"
import { Marker, MarkerContent } from "./ui/marker"
import {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
} from "./ui/message-scroller"
import {
  Trace,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
} from "./ui/trace"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "./ui/sheet"
import { CodeBlock, CodeBlockContent } from "./ui/code-block"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from "./ui/alert-dialog"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemHeader,
  ItemTitle,
} from "./ui/item"
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "./ui/resizable"
export const formatPayload = (v: unknown) =>
  typeof v === "string" ? v : (JSON.stringify(v, null, 2) ?? "Not reported")
function Timer({
  epoch,
  countdown = false,
}: {
  epoch: number
  countdown?: boolean
}) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const seconds = Math.max(
    0,
    Math.floor((countdown ? epoch * 1000 - now : now - epoch * 1000) / 1000)
  )
  return (
    <span className="font-mono tabular-nums">
      {countdown ? "Expires in " : ""}
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  )
}
function Gate({ runId, approval }: { runId: string; approval: Approval }) {
  const app = useApp(),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState<string | null>(null),
    [error, setError] = useState("")
  async function answer(id: string) {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      await app.answer(runId, approval.approval_id, id)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not deliver permission")
      setBusy(false)
    } finally {
      setConfirm(null)
    }
  }
  return (
    <Item
      className="approval-gate"
      data-approval-gate
      tabIndex={0}
      role="region"
      aria-label={`Approval required: ${approval.tool_call.title || "tool"}`}
      onKeyDown={(e) => {
        if (
          e.target !== e.currentTarget ||
          e.metaKey ||
          e.ctrlKey ||
          e.altKey ||
          e.repeat
        )
          return
        const id =
          e.key === "Enter" || e.key.toLowerCase() === "d"
            ? "deny"
            : e.key.toLowerCase() === "a"
              ? "allow_once"
              : e.key.toLowerCase() === "s"
                ? "allow_session"
                : null
        if (id && approval.options.some((o) => o.option_id === id)) {
          e.preventDefault()
          void answer(id)
        }
      }}
    >
      <ItemHeader>
        <ItemTitle>
          <ShieldAlert className="size-4 text-danger" />
          Approval required ·{" "}
          {approval.tool_call.title || approval.tool_call.kind || "Tool"}
        </ItemTitle>
        <Timer epoch={approval.expires_at} countdown />
      </ItemHeader>
      <ItemContent className="min-w-0 basis-full">
        <CodeBlock size="sm">
          <CodeBlockContent wrap className="max-h-44">
            {formatPayload(
              approval.tool_call.raw_input ?? approval.tool_call.content
            )}
          </CodeBlockContent>
        </CodeBlock>
        <p className="text-xs text-muted-foreground">
          {
            app.projects.find(
              (p) => p.id === app.runs[runId]?.summary.project_id
            )?.path
          }{" "}
          · {headcode(runId)}
        </p>
      </ItemContent>
      <ItemActions className="flex-wrap">
        {approval.options.map((o) => (
          <Button
            key={o.option_id}
            size="sm"
            variant={o.option_id === "deny" ? "default" : "outline"}
            disabled={busy}
            onClick={() =>
              o.option_id === "allow_always"
                ? setConfirm(o.option_id)
                : void answer(o.option_id)
            }
          >
            {busy && <Spinner />}
            {o.name}
            {["deny", "allow_once", "allow_session"].includes(o.option_id) && (
              <Kbd>
                {o.option_id === "deny"
                  ? "D"
                  : o.option_id === "allow_once"
                    ? "A"
                    : "S"}
              </Kbd>
            )}
          </Button>
        ))}
      </ItemActions>
      {error && (
        <p className="basis-full text-sm" role="alert">
          {error}{" "}
          <Button variant="link" size="xs" onClick={() => void app.refresh()}>
            Refresh run
          </Button>
        </p>
      )}
      <AlertDialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open) setConfirm(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Allow future requests?</AlertDialogTitle>
            <AlertDialogDescription>
              This uses Hermes’ “Allow always” permission scope for this tool
              request. Future matching requests may proceed without asking.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep asking</AlertDialogCancel>
            <Button
              disabled={busy}
              onClick={() => confirm && void answer(confirm)}
            >
              Allow always
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Item>
  )
}
function ToolLine({ tool, onOpen }: { tool: Tool; onOpen: () => void }) {
  const done = tool.status === "completed",
    failed = tool.status === "failed"
  return (
    <button
      className="tool-row"
      onClick={onOpen}
      aria-label={`Inspect ${tool.title || tool.kind || "tool"}: ${tool.status || "pending"}`}
    >
      <TraceLine
        status={
          failed
            ? "error"
            : done
              ? undefined
              : tool.status === "in_progress"
                ? "running"
                : "pending"
        }
      >
        <TraceIcon>
          {done ? <Check /> : failed ? <X /> : <Terminal />}
        </TraceIcon>
        <TraceTitle>{tool.title || tool.kind || "Tool"}</TraceTitle>
        <span className="tool-arguments">{formatPayload(tool.raw_input)}</span>
        <TraceDescription>
          {tool.duration_ms == null
            ? "—"
            : `${(tool.duration_ms / 1000).toFixed(2)}s`}
        </TraceDescription>
      </TraceLine>
    </button>
  )
}
export function MissionControl() {
  const app = useApp(),
    run = app.selectedId ? app.runs[app.selectedId] : undefined
  const [detail, setDetail] = useState<Tool | null>(null)
  const live =
    run && !terminal(run.summary.status) && run.summary.status !== "idle"
  const follow =
    run?.summary.status === "idle" && run.summary.transport === "acp"
  const canSend =
    !app.error &&
    !app.loading &&
    !!app.projectId &&
    !live &&
    !app.busy &&
    !!app.draft.trim()
  const pending = run ? approvals(run) : []
  const project = app.projects.find(
    (p) => p.id === (run?.summary.project_id ?? app.projectId)
  )
  const composerProject =
    follow || live ? project : app.projects.find((p) => p.id === app.projectId)
  return (
    <ResizablePanelGroup orientation="horizontal">
      <ResizablePanel defaultSize="40%" minSize="28%">
        <section className="pane" aria-label="Conversation and dispatch">
          <header className="pane-header">
            <h1>
              {run
                ? `${headcode(run.summary.id)} · ${project?.name || "Project"}`
                : "Dispatch a task"}
            </h1>
            <span className="truncate text-xs text-muted-foreground">
              {run
                ? run.summary.transport === "oneshot"
                  ? "One-shot · no approval gate"
                  : `ACP · ${run.summary.model || "Default model"}`
                : "New task"}
            </span>
            {run && (
              <Button
                className="ml-auto"
                size="xs"
                variant="ghost"
                onClick={() =>
                  void app.control(
                    run.summary.id,
                    run.summary.status === "idle" ? "close" : "cancel"
                  )
                }
                disabled={terminal(run.summary.status)}
              >
                {run.summary.status === "idle" ? "Close" : "Cancel run"}
              </Button>
            )}
          </header>
          <div className="min-h-0 flex-1">
            <MessageScrollerProvider key={run?.summary.id ?? "new"} autoScroll>
              <MessageScroller>
                <MessageScrollerViewport>
                  <MessageScrollerContent className="p-4">
                    {run?.turns.length ? (
                      run.turns.map((turn, i) => (
                        <MessageScrollerItem
                          key={turn.id}
                          messageId={turn.id}
                          scrollAnchor
                        >
                          <div className="flex flex-col gap-5">
                            {i > 0 && (
                              <Marker variant="separator">
                                <MarkerContent>Follow-up</MarkerContent>
                              </Marker>
                            )}
                            <Message align="end">
                              <MessageContent>
                                <Bubble align="end">
                                  <BubbleContent className="whitespace-pre-wrap">
                                    {turn.user}
                                  </BubbleContent>
                                </Bubble>
                              </MessageContent>
                            </Message>
                            {turn.items
                              .filter((p) => p.type === "text")
                              .map((p, j) => (
                                <Message key={j}>
                                  <MessageContent>
                                    <Bubble variant="ghost">
                                      <BubbleContent className="whitespace-pre-wrap">
                                        {"text" in p ? p.text : ""}
                                      </BubbleContent>
                                    </Bubble>
                                  </MessageContent>
                                </Message>
                              ))}
                          </div>
                        </MessageScrollerItem>
                      ))
                    ) : (
                      <Empty>
                        <EmptyHeader>
                          <EmptyMedia>
                            <Radio className="size-6 text-occupied" />
                          </EmptyMedia>
                          <EmptyTitle>
                            {app.error
                              ? "Reconnect to Hermes"
                              : run
                                ? "Loading conversation…"
                                : "What should Hermes work on?"}
                          </EmptyTitle>
                          <EmptyDescription>
                            {app.error
                              ? "Start the local bridge, then retry the connection. Your draft stays here."
                              : "Choose an allowlisted project above, describe the task below, and send. Approvals will appear in the activity pane."}
                          </EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    )}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          </div>
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault()
              if (canSend) void app.send()
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="composer">
                  {follow
                    ? `Follow up in ${composerProject?.name}`
                    : live
                      ? `Draft follow-up in ${composerProject?.name || "run project"}`
                      : `New task in ${composerProject?.name || "selected project"}`}
                </FieldLabel>
                <InputGroup>
                  <InputGroupTextarea
                    id="composer"
                    name="prompt"
                    aria-label="Task prompt"
                    placeholder={
                      live
                        ? "Run in progress. Draft a follow-up…"
                        : "Describe the task…"
                    }
                    value={app.draft}
                    onChange={(e) => app.setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        (e.metaKey || e.ctrlKey) &&
                        e.key === "Enter" &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault()
                        if (canSend) void app.send()
                      }
                    }}
                    className="max-h-48 min-h-24"
                  />
                  <InputGroupAddon align="block-end">
                    <span className="mr-auto text-xs">
                      {follow
                        ? "Existing ACP session"
                        : live
                          ? "Waiting for current turn"
                          : "ACP preferred · approval gate"}
                    </span>
                    <InputGroupButton
                      type="submit"
                      variant="default"
                      size="sm"
                      disabled={!canSend}
                    >
                      {app.busy ? <Spinner /> : <Send />}Send<Kbd>⌘↵</Kbd>
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
              </Field>
            </FieldGroup>
          </form>
        </section>
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel defaultSize="60%" minSize="35%">
        <section className="pane" aria-label="Live activity">
          <header className="pane-header">
            <h2>Live activity</h2>
            <span className="text-xs text-muted-foreground">
              Tools first · expand reasoning
            </span>
            {run && (
              <Badge variant="outline" className="ml-auto">
                {activity(run)}
              </Badge>
            )}
          </header>
          {pending.length > 0 && (
            <div className="gate-stack">
              {pending.map((p) => (
                <Gate
                  key={p.approval_id}
                  runId={run!.summary.id}
                  approval={p}
                />
              ))}
            </div>
          )}
          {run?.disconnected && (
            <p className="state-note" role="status">
              Stream disconnected. Reconnecting… Approval state may be stale.
            </p>
          )}
          {run?.gap && (
            <p className="state-note" role="status">
              Earlier events are no longer in the buffer. This stream is
              incomplete.
            </p>
          )}
          {run?.summary.error && (
            <p className="state-note" role="alert">
              Run failed: {run.summary.error}
            </p>
          )}
          <div className="activity-scroll">
            {run?.turns.length ? (
              run.turns.map((turn, i) => (
                <div key={turn.id} className="mb-5 flex flex-col gap-3">
                  {i > 0 && (
                    <Marker variant="separator">
                      <MarkerContent>Turn {i + 1}</MarkerContent>
                    </Marker>
                  )}
                  <Trace>
                    {turn.items.map((part, j) =>
                      part.type === "tool" ? (
                        pending.some(
                          (p) => p.tool_call.tool_call_id === part.tool_call_id
                        ) ? null : (
                          <ToolLine
                            key={part.tool_call_id}
                            tool={part}
                            onOpen={() => setDetail(part)}
                          />
                        )
                      ) : part.type === "thought" ? (
                        <details key={j} className="reasoning">
                          <summary>
                            <Brain className="size-4" />
                            <span>Reasoning</span>
                            <ChevronRight className="ml-auto size-3" />
                          </summary>
                          <p className="wrap-break-word whitespace-pre-wrap">
                            {part.text}
                          </p>
                        </details>
                      ) : part.type === "approval" && part.outcome ? (
                        <p
                          key={j}
                          className="px-2 text-xs text-muted-foreground"
                        >
                          Permission: {part.outcome.replaceAll("_", " ")}
                        </p>
                      ) : null
                    )}
                  </Trace>
                </div>
              ))
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia>
                    <Terminal className="size-6" />
                  </EmptyMedia>
                  <EmptyTitle>Execution appears here</EmptyTitle>
                  <EmptyDescription>
                    Tool calls and their arguments stay visible. Reasoning is
                    available when you need it.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </div>
          <footer className="pane-footer">
            <Clock className="size-3" />
            {run ? <Timer epoch={run.summary.created_at} /> : <span>—</span>}
            <span className="ml-auto font-mono">
              Context{" "}
              {run?.usage
                ? `${run.usage.used.toLocaleString()} / ${run.usage.size.toLocaleString()}`
                : "not reported"}
            </span>
          </footer>
        </section>
      </ResizablePanel>
      <Sheet
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) setDetail(null)
        }}
      >
        <SheetContent className="tool-sheet">
          <SheetHeader>
            <SheetTitle>
              {detail?.title || detail?.kind || "Tool detail"}
            </SheetTitle>
            <SheetDescription>
              {detail?.status || "Pending"} · {detail?.tool_call_id}
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-4 overflow-auto px-4 pb-4">
            <h3 className="font-medium">Arguments</h3>
            <CodeBlock>
              <CodeBlockContent wrap>
                {formatPayload(detail?.raw_input)}
              </CodeBlockContent>
            </CodeBlock>
            <h3 className="font-medium">Output</h3>
            <CodeBlock>
              <CodeBlockContent wrap>
                {formatPayload(detail?.raw_output ?? detail?.content)}
              </CodeBlockContent>
            </CodeBlock>
          </div>
        </SheetContent>
      </Sheet>
    </ResizablePanelGroup>
  )
}
