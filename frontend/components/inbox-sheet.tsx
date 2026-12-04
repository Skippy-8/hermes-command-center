"use client"
import { useState } from "react"
import { CircleAlert, FileText, Inbox as InboxIcon } from "lucide-react"
import { useBots } from "./bots-state"
import { Ago } from "./elapsed"
import { ReportMarkdown } from "./report-markdown"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./ui/sheet"

/** Two-line list preview: Markdown syntax stripped, table rows read as "a · b · c". */
function preview(body: string) {
  return body
    .split("\n")
    .filter((l) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(l))
    .map((l) => l.replace(/^\s*(#+|[-*]|\d+\.)\s+/, "").replace(/^\||\|$/g, "").replace(/\s*\|\s*/g, " · "))
    .join(" ")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** Results of background work, newest first. Bodies are untrusted Markdown, rendered without HTML. */
export function InboxSheet() {
  const bots = useBots()
  const [openId, setOpenId] = useState<string | null>(null)
  const items = bots.inbox.items
  const open = items.find((i) => i.id === openId) ?? null

  function select(id: string, read: boolean) {
    setOpenId(id)
    if (!read) void bots.markInbox(id, "read")
  }

  return (
    <Sheet open={bots.inboxOpen} onOpenChange={bots.setInboxOpen}>
      <SheetContent side="right" className="tool-sheet flex flex-col gap-0 p-0">
        <SheetHeader className="border-b">
          <SheetTitle>Inbox</SheetTitle>
          <SheetDescription>
            Reports from scheduled bots and the model sweep. {bots.inbox.unread} unread.
          </SheetDescription>
        </SheetHeader>
        {items.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <InboxIcon />
              </EmptyMedia>
              <EmptyTitle>Nothing here yet</EmptyTitle>
              <EmptyDescription>
                When a bot finishes, its report lands here. Set one up under Bots.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,45%)_minmax(0,55%)]">
            <ul className="min-h-0 overflow-auto border-b" aria-label="Inbox items">
              {items.map((item) => (
                <li key={item.id} className="inbox-item">
                  <button
                    className="catalog-row"
                    aria-pressed={item.id === openId}
                    onClick={() => select(item.id, item.read)}
                  >
                    <span className="flex items-center gap-2">
                      {item.kind === "failure" ? (
                        <CircleAlert className="size-4 text-danger" aria-hidden="true" />
                      ) : (
                        <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
                      )}
                      <strong className={item.read ? "font-normal" : "font-semibold"}>{item.title}</strong>
                      {!item.read && <Badge variant="secondary">New</Badge>}
                      {item.kind === "failure" && <Badge variant="destructive">Failed</Badge>}
                      <span className="ml-auto text-xs text-muted-foreground">
                        <Ago seconds={item.at} />
                      </span>
                    </span>
                    <span className="line-clamp-2 text-xs text-muted-foreground">{preview(item.body)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <section className="flex min-h-0 flex-col" aria-label="Selected report">
              {open ? (
                <>
                  <div className="pane-header">
                    <h2 className="truncate">{open.title}</h2>
                    <span className="text-xs text-muted-foreground">{new Date(open.at * 1000).toLocaleString()}</span>
                    <Button
                      className="ml-auto"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void bots.markInbox(open.id, "dismiss")
                        setOpenId(null)
                      }}
                    >
                      Dismiss
                    </Button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
                    <ReportMarkdown>{open.body}</ReportMarkdown>
                  </div>
                </>
              ) : (
                <p className="p-4 text-sm text-muted-foreground">Select a report to read it.</p>
              )}
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
