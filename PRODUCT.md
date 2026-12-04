# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js (App Router) + Tailwind + shadcn/ui, from the user's brief. The frontend runs on
127.0.0.1:49502 and talks only to the local FastAPI bridge (127.0.0.1:49500) through Next.js
route handlers. See ARCHITECTURE.md.

## Users

One person: the owner of this Mac, who runs the Hermes agent across their own projects. They are
a developer who works from the keyboard. The Command Center stays **open all day on an external
monitor** as a supervisor while Hermes works. They glance at it, act on what needs them, and go back
to their main work.

## Product Purpose

A local control room for Hermes: dispatch tasks into allowlisted projects, watch tool calls and
reasoning as they stream, answer Hermes' permission requests, move work between projects through
ai-memory handoffs, and check the OmniRoute models Hermes runs on. Success means nothing Hermes is
waiting on goes unnoticed, and acting on it takes seconds, without leaving the keyboard.

## Positioning

It is the only view that joins Hermes' live ACP stream (reasoning, tool calls, permission requests),
its read-only session history, ai-memory's cross-project handoffs and OmniRoute's model routing,
all on one machine. Secrets stay server-side, and hard privacy boundaries are enforced in the bridge.

## Operating Context

- Glanced at in passing from a second monitor while the user is working in another app.
- Hot paths, each used many times a day and each needing the fewest keystrokes:
  answering approvals, dispatching tasks, reading the live stream, and picking up handoffs.
- A pending approval blocks Hermes until it is answered or times out (`approvals.timeout`, 300 s),
  so it must be noticeable from across the desk.
- Projects come only from the allowlist: `~/Projects/*` plus any `extra_projects` in `hcc.local.toml`.

## Capabilities and Constraints

- Desktop only. Minimum supported width: **1440px** (external monitor). No mobile or tablet layout.
- Both servers bind to `127.0.0.1` only. No secrets in browser bundles or responses.
- `~/.hermes/state.db` is read-only. Mutations go through the `hermes` CLI, ACP, or ai-memory.
- Hermes' `smart` approval mode auto-approves commands it judges low-risk. Only escalated commands
  and file edits (the default ACP mode asks before edits) reach the dashboard.
- Terminology: *run* (one Hermes ACP process/session started from the dashboard), *approval*
  (a Hermes permission request), *handoff* (an ai-memory cross-session handoff), *project*
  (an allowlisted folder).

## Brand Commitments

Binding constraints from the user: dark mode, high information density, keyboard-first navigation,
and `tabular-nums` for every latency and token counter.

## Evidence on Hand

All data is live and local: Hermes sessions in `state.db`, ai-memory projects and handoffs,
OmniRoute's model list (about 1,177 models), and runs started from the dashboard. There are no
customers, testimonials or metrics, and none should be invented. When a source is empty or
unreachable, show that state, never placeholder data.

## Product Principles

1. **Nothing waiting goes unseen.** A blocked Hermes (a pending approval) outranks everything else
   on screen.
2. **Every hot path is keyboard-reachable** in a couple of keystrokes from anywhere.
3. **Readable at a glance.** State shows through position, labels and icons, not only color, and
   still makes sense from across the desk.
4. **Truthful.** Show what the bridge actually reports, including errors, hidden-by-privacy counts
   and the transport (ACP vs one-shot), with no optimistic fakes.
5. **Boundaries are visible.** Privacy rules and denied paths are explained, not silently absent.

## Accessibility & Inclusion

Full keyboard operation with visible focus. WCAG AA contrast in the dark theme. Status is never
conveyed by color alone. Respect `prefers-reduced-motion`.
