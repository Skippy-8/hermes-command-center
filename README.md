# Hermes Command Center

A local web dashboard for running and supervising a Hermes AI agent on your own machine. You start
tasks in a chosen project, watch the agent's tool calls and reasoning as they stream in, and answer
its permission requests from one screen. It also browses project history and ai-memory, shows
installed skills, tests OmniRoute models and schedules recurring bots.

It is built for one person on one Mac. Both servers bind to 127.0.0.1, the bridge reads Hermes'
database without ever writing to it, and a path guard keeps folders you name out of every run.

The six views:

- **Mission Control:** compact current-activity rows, live tool calls, expandable reasoning,
  approval gates, tool details, follow-ups and cancellation.
- **Memory & Handoffs:** cross-project handoffs, deliberate accept-and-draft, recovery copies,
  scoped search and plain-text page previews.
- **Projects:** allowlisted folders, read-only session history, memory counts with explicit
  association when names differ, and dispatch into a chosen project.
- **Models:** searchable/paginated routing catalog, on-demand ping, backed-up default changes,
  restore, and a long-context tool-call test. Model changes affect new Hermes runs.
- **Skills & Privacy:** read-only installed skill catalog/previews and on-demand boundary checks.
- **Claude Code archive:** scans `~/.claude/projects` JSONL sessions, reviews them before import,
  and exposes imported prompts and replies in Projects through a separate archive index.
- **Bots:** Hermes Automation Blueprints plus this repo's developer bots (`hermes-plugin/hcc-bots`),
  scheduled through Hermes cron, with run-now, pause/resume, history and a model-sweep
  instrument. Running bots show in the activity strip; their reports land in the **Inbox**.

### Bots setup

Scheduled bots fire only while the Hermes gateway runs. It is installed as a login service
(`hermes gateway install`; check with `hermes cron status`, remove with `hermes gateway uninstall`).
The developer bots are a Hermes plugin symlinked into `~/.hermes/plugins/hcc-bots` and enabled
with `hermes plugins enable hcc-bots`. The bridge starts its own headless `hermes serve` on
127.0.0.1:49510 with an in-memory token to use Hermes' cron/blueprint REST API; it stops with the
bridge. Email blueprints are hidden and delivery is limited to the local inbox or Hermes bot chat.

## Configure

Copy `hcc.example.toml` to `hcc.local.toml` (gitignored) and list your own folders:

- `deny`: folders under your home folder that the dashboard never hands to Hermes and hides from
  history. A trailing `*` matches any name that starts with the rest. Any `.env*` file is always
  refused.
- `extra_projects`: folders outside `~/Projects` that should appear in the project list.

Without the file, projects come only from `~/Projects` and only `.env*` files are refused.

## Run

The app uses Node 24/npm and uv on macOS. Install frontend dependencies with `npm ci` inside
`frontend/`; uv manages backend dependencies from `backend/pyproject.toml` and `uv.lock`.
Hermes, ai-memory and OmniRoute must already be configured locally.

```bash
./scripts/dev.sh
```

Open http://127.0.0.1:49502. The bridge uses 127.0.0.1:49500. The launcher refuses occupied ports
before starting either process and stops both child services on exit.

To run the production frontend, build it first, then use two terminals:

```bash
# Terminal 1
cd backend
uv run python -m hcc
```

```bash
# Terminal 2
cd frontend
npm run build
npm run start
```

## Keyboard

Command/Ctrl K opens commands. Option 1–6 changes views; Option I opens the inbox. Option A deliberately focuses the
oldest approval; D/Enter denies, A allows once, and S allows the session only while the gate
itself has focus and those options were offered. Normal button keyboard behavior is preserved.
Slash focuses the composer; Command/Ctrl Enter sends. New approvals never take typing focus.

## Boundaries

Both dashboard servers bind only to loopback. The browser talks only to same-origin Next.js
routes. Bridge, ai-memory and OmniRoute credentials remain server-side and are redacted from
responses. No public frontend secret environment variables are required.

`~/.hermes/state.db` is opened through a read-only URI with `query_only=1`; its WAL presence is
checked before opening. The audit's no-row write probe uses that same protected handle and must
be refused. Project paths are resolved and guarded on the server. This boundary constrains what
the dashboard hands to Hermes; it is not a sandbox for Hermes tools.

The skill catalog searches only the installed Claude and Hermes roots, including categorized
skills, and excludes clone-only targets under `~/Tools`. It has no install/edit endpoints.

Claude Code archive import reads local JSONL files without modifying them. Imported history is
stored in the gitignored `.hcc/claude-code-import.json` file and is never written into
`~/.hermes/state.db`; the Projects view labels it separately as imported, read-only history.

The audit reports OmniRoute's existing external listener as a warning; the dashboard does not
reconfigure that separate service. An unavailable check is labelled **Not verified**, never Pass.

Handoff acceptance consumes the pending handoff and prepares an unsent draft. Recovery copies
of the prepared draft and the replaced composer draft remain in this browser's local storage.
Model switches back up Hermes configuration before invoking its CLI and reading the value back;
the last switch/restore target is retained for the browser session.

## Verification

```bash
cd backend
uv run pytest -q
```

```bash
cd frontend
npm run lint
npm run typecheck
npm test
npm run build
```

With both services running and Python Playwright plus Chrome installed:

```bash
python3 scripts/verify_ui.py
```

This checks all five pages at 1440×900 and 1920×1080, keyboard routes, history/skill previews,
model actions through explicit fixtures, browser responses for exact secret values, and database
plus WAL fingerprints. It never consumes real handoffs or changes real model configuration.
The live model ping/tool-test was separately checked against the configured default model.

`python3 scripts/audit_ui.py` runs axe-core when the official `axe.min.js` distribution has been
placed in the runtime-only `.hcc/` directory. Browser verification artifacts are under
`.impeccable/review/final/`. Automated accessibility checks supplement manual keyboard and
visual review; they do not certify accessibility for every possible state.

This is a desktop interface with a 1440px minimum supported width. `DESIGN.md` describes its
visual system. `ARCHITECTURE.md` describes boundaries and endpoints. `HANDOFF.md` is the historical
pre-implementation Stage 3 snapshot; use this README and the current source for completion status.
