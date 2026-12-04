import { test } from "node:test"
import assert from "node:assert/strict"
import { createView, reduceEvent, approvals, activity } from "./run-state.ts"
import type { RunSummary } from "./api.ts"
const summary: RunSummary = {
  id: "abcdef012345",
  project_id: "p",
  transport: "acp",
  model: null,
  status: "starting",
  session_id: null,
  created_at: 1,
  pending_approvals: [],
  last_event_id: 0,
  error: null,
}
function harness() {
  let v = createView(summary)
  let id = 0
  return {
    emit(type: string, data: Record<string, unknown>, at = 1000) {
      v = reduceEvent(v, { id: ++id, type, data, at })
      return v
    },
    get view() {
      return v
    },
  }
}
test("repeated thought/tool/approval cycles retain identity and resolve permissions", () => {
  const h = harness()
  h.emit("user", { text: "Inspect" })
  h.emit("thought", { text: "One " })
  h.emit("thought", { text: "two" })
  assert.deepEqual(h.view.turns[0].items[0], {
    type: "thought",
    text: "One two",
  })
  h.emit("tool", { tool_call_id: "t", status: "in_progress", title: "Read" })
  assert.equal(activity(h.emit("status", { status: "running" })), "Read")
  h.emit("approval", {
    approval_id: "a",
    options: [],
    tool_call: { tool_call_id: "t", raw_input: { path: "safe-probe.txt" } },
    expires_at: 300,
  })
  assert.equal(approvals(h.view).length, 1)
  assert.deepEqual(
    (
      h.view.turns[0].items.find((p) => p.type === "tool") as {
        raw_input: unknown
      }
    ).raw_input,
    { path: "safe-probe.txt" }
  )
  h.emit("tool", { tool_call_id: "perm-check-1", status: "completed" })
  assert.equal(h.view.turns[0].items.length, 3)
  h.emit("approval_resolved", { approval_id: "a", outcome: "allow_once" }, 2000)
  assert.equal(approvals(h.view).length, 0)
  assert.equal(h.view.clearedAt, 2000)
  h.emit(
    "tool",
    { tool_call_id: "t", status: "completed", raw_output: "done" },
    2500
  )
  assert.equal(h.view.turns[0].items.filter((p) => p.type === "tool").length, 1)
  h.emit("thought", { text: "Another cycle" })
  assert.equal(h.view.turns[0].items.length, 4)
  h.emit("status", { status: "idle" })
  assert.equal(activity(h.view), "Ready for follow-up")
  h.emit("user", { text: "Follow up" })
  assert.equal(h.view.turns.length, 2)
})
test("replay duplicates are ignored and terminal events clear pending gates", () => {
  const h = harness()
  h.emit("user", { text: "Task" })
  h.emit("approval", {
    approval_id: "a",
    options: [],
    tool_call: {},
    expires_at: 100,
  })
  const duplicate = reduceEvent(h.view, {
    id: 2,
    type: "text",
    data: { text: "duplicate" },
    at: 0,
  })
  assert.equal(duplicate, h.view)
  h.emit("done", { status: "cancelled" })
  assert.equal(approvals(h.view).length, 0)
})
test("usage only displays reported context capacity and records replay gaps", () => {
  const h = harness()
  h.emit("usage", { input_tokens: 123 })
  assert.equal(h.view.usage, undefined)
  h.emit("usage", { used: 50, size: 100 })
  assert.deepEqual(h.view.usage, { used: 50, size: 100 })
  assert.equal(h.emit("gap", { missed_from: 1, missed_to: 5 }).gap, true)
})
