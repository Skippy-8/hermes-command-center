# Hermes Command Center frontend

Run the bridge from `../backend` with `uv run python -m hcc`, then run `npm run dev` here.
Open http://127.0.0.1:49502. Both services bind only to loopback.

Mission Control supervises ACP runs, tool execution and approvals. The Memory view searches
ai-memory and prepares handoff drafts. Projects provides session history; Models provides ping,
backed-up default switching/restore and a long-context tool test; Skills & Privacy provides
read-only installed-skill previews and live boundary evidence. Project/model controls in the toolbar apply to new tasks.
An idle ACP run accepts follow-ups; choose New task to start a separate run.

Keyboard: Command-K opens commands, Option-1–5 changes views, Option-A focuses the oldest
approval, slash focuses the composer, and Command-Enter sends. Approval letters apply only
while the gate itself has focus. Native button keyboard behavior is preserved.

Verification: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
Tests use Node's built-in TypeScript stripping (Node 24 on this machine).

The browser calls only same-origin `/api/bridge/*`. The server-only bridge module reads the
local bridge token. No secret is configured through public frontend environment variables.

Handoff acceptance consumes the handoff and saves an unsent draft. The latest prepared draft
and the draft it replaced have a local recovery copy; recovery controls are on the Memory view.
