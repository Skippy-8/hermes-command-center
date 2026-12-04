---
version: 1
slug: "frontend-app-page-tsx"
primary_target: "frontend/app/page.tsx"
related_targets: ["frontend/app/memory/page.tsx", "frontend/app/projects/page.tsx", "frontend/app/models/page.tsx", "frontend/app/audit/page.tsx"]
---

## Scope

Hermes Command Center app shell plus View 1 (Mission Control, `/`) and View 2 (Memory & Handoffs,
`/memory`). Mode: Operate. Desktop-only, 1440px minimum. Always-open supervisor on a second monitor.
Hot paths: answering approvals, dispatching, reading the stream, picking up handoffs.

## Direction contract

THESIS: An always-open supervisor makes blocked work unmistakable and current activity truthful.

OWN-WORLD: Preserve the deep green-grey ground, off-white ink, amber activity, red approval signals and brief green permission-delivered feedback. System sans and mono for data; hairline seams. Task and project are primary identities; four-character headcodes are secondary shortcut handles.

STORY: Read the task requiring attention, inspect its tool arguments, answer its approval, then resume supervision. Handoffs prepare drafts without automatically dispatching them.

FIRST VIEWPORT: 56px navigation rail and 44px toolbar. Compact activity rows show task, project, current state, secondary headcode and bounded context usage. No five-stage tracks or completion estimates. A resizable chat/activity split sits below. The activity stream is tools-first, with reasoning collapsed into expandable groups. Pending approvals stay outside traces and remain prominent.

FORM: Signal Box palette and approval emphasis, revised by explicit user decision on 2026-10-22. Replace the former seed:4678378b296a9a1d five-stage diagram with compact activity rows. Preserve held > running > idle > ended salience and distinct line forms, without implying sequential progress. Expand selected-run details while keeping other rows compact.

FINISH: Inspect rendered states, run a fresh finish review, record the verdict and document the implemented system in DESIGN.md and .impeccable/design.json. No shipping raster assets are required.

## Confirmed interaction decisions

- Tools first; reasoning groups start collapsed and expand on request.
- Distinguish new-task defaults from the selected run's project, model and transport.
- Label approvals literally, show expiry, and retain exact offered permission scopes.
- Display ACP context used/size; show other counters only when actually reported.
- Preserve draft context before consuming a handoff and protect existing drafts.
- Keep gate shortcuts local to deliberate gate focus; never steal focus on arrival.

## Whole-app extension (2026-10-23)

The user requested all remaining views. Projects uses an allowlisted folder list beside read-only
session history and explicit memory-project association. Models uses a searchable, paginated
catalog beside the on-demand 15k-token tool test, with ping, backed-up default changes and restore.
Skills & Privacy pairs fixed-target boundary evidence with read-only installed skill previews.
All five destinations are real navigation links and support Option-1 through Option-5.
No new palette, type, motion or identity system is introduced.

