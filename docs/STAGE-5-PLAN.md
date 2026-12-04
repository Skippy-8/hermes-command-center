# Stage 5 plan: Hermes as an always-on assistant

Status: **approved with decisions (2026-10-23).** Baseline committed as `f0fb318`.

## Decisions

- **Reach:** local + web only. No email, calendar, messaging, purchases or payments.
- **Crawler:** Crawl4AI **Cloud first, then the local library**, compared on the same URLs
  (speed, Markdown quality, cost). The cloud key lives server-side in `~/.hermes/.env` as
  `CRAWL4AI_API_KEY`, entered by the user after rotating the key exposed in chat. It never goes
  in the repo or the browser.
- **Integrations:** graphify, agent-lookout (idea only, read-only), Front-End-Checklist, and
  **ponytail**. The user explicitly approved ponytail as an exception to the curated-skills-only
  rule. Firecrawl and meta-n stay deferred.

## Findings that change 5a (verified 2026-10-23)

1. **Hermes already has premade bots: "Automation Blueprints"** (`cron/blueprint_catalog.py`).
   Each one is a slot form (time, weekdays, topic…) that becomes a cron job, and Hermes says
   "there is no second job engine". Built-ins include Morning briefing, Weekly review, Topic news
   digest, Competitor news watch, Habit check-in, Price & availability watch, Bills reminder and
   Evening wind-down. Plugins can add more through `ctx.register_automation_blueprint`. **Plan:**
   the Bots view renders Hermes' blueprints, and our developer bots (repo health, model sweep,
   map project, front-end audit, research digest) are added **as a Hermes plugin**, so they're
   first-class everywhere. The `bots/*.yaml` registry below is dropped.
2. **The cron scheduler isn't running.** `hermes cron status` reports that no scheduler is serving
   profile `default`, so jobs won't fire. Scheduled bots need the Hermes gateway running, either
   `hermes gateway install` (a user launchd service) or `hermes gateway run` in the foreground.
   **This is the user's decision.**
3. **Hermes has its own web dashboard and backend** (`hermes dashboard`, `hermes serve`, a
   JSON-RPC/WebSocket server on 127.0.0.1:9119). It has pages for Cron/Blueprints, Sessions,
   Analytics, Skills, Models, Plugins, Logs and Channels. The Command Center should focus on what
   that dashboard doesn't do: approval-first supervision, cross-project memory and handoffs, the
   animated activity view, and the bots and inbox hub. It shouldn't duplicate those pages.
4. **Motion must stay truthful.** DESIGN.md (from the Stage 3 finish review) bans five-stage
   tracks that "imply sequential completion estimates", following PRODUCT.md's "no optimistic
   fakes". Every animation below is therefore triggered by a **real event** (a tool started or
   finished, an approval arrived or cleared, a run started or ended, a scheduled time changed),
   never by a guessed stage or a fake progress bar. The "trains travel through five sections"
   idea is replaced by "a train advances one sleeper per real event, and stops when work stops".
   DESIGN.md gets amended for this when 5a ships.

## 5a status: built and verified (2026-10-23)

- **Bridge:**
  - `hermes_api.py` runs a headless `hermes serve` on 127.0.0.1:49510 with an in-memory token,
    redacted everywhere.
  - `bots.py` enforces the policy: email hidden, delivery local or bot-chat only, project slot
    allowlisted, which becomes the `workdir`.
  - "Run now" is fired in the background, because Hermes runs the job inside the trigger request.
  - `inbox.py` collects cron outputs (`[SILENT]` skipped) plus bridge-native results.
  - The model sweep is a bridge-native bot.
  - 95 backend tests.
- **Plugin:** `hermes-plugin/hcc-bots` registers the Developer briefing and Repo health check
  blueprints. The briefing is restricted to allowlisted projects, after a live test surfaced
  content from a private project in ai-memory.
- **Frontend:**
  - Bots view (⌥6): departure board, catalog, setup and history drawers.
  - Inbox drawer (⌥I), with safe Markdown.
  - Freight lane in the activity strip: the engine moves one sleeper per reported tool call, and
    a run's arrival is detected from run end or a new `last_run_at`.
  - Split-flap next-run times and the popping unread count.
- **Live-verified:**
  - briefing created through the UI and run;
  - freight lane advanced with Hermes' tool-call count;
  - arrival shown for a 5 s run;
  - model sweep: 7 models OK, tool test passed at 15,074 prompt tokens;
  - no secrets in browser responses or the bundle;
  - impeccable detector: 0 findings.
- **Left scheduled:** Developer briefing, weekdays 08:30, local delivery.
- **Not in 5a:** repo-health and research-digest *runs* (repo health is set up only, not run),
  graphify, the crawl4ai comparison, the agent-lookout lane, the front-end audit bot and ponytail
  are all 5b.

## 5a architecture (decided 2026-10-23)

- **Scheduler:** done. `hermes gateway install` registered `~/Library/LaunchAgents/ai.hermes.gateway.plist`
  (starts at login, restarts on crash). `hermes cron status`: "Gateway is running — cron jobs will
  fire automatically." There are no messaging platforms configured, so it only schedules.
  Remove it with `hermes gateway uninstall`.
- **Cron and blueprints go through Hermes' own dashboard REST API**, the same one its web UI uses:
  - `GET /api/cron/blueprints` and `POST /api/cron/blueprints/instantiate`;
  - `GET|POST /api/cron/jobs`, `GET /api/cron/jobs/{id}/runs`;
  - `POST /api/cron/jobs/{id}/pause|resume|trigger`, `DELETE /api/cron/jobs/{id}`.

  The bridge starts a **headless Hermes backend on loopback** as a child process, with
  `HERMES_DASHBOARD_SESSION_TOKEN` set to a token the bridge mints. It calls the API with
  `X-Hermes-Session-Token`, and the token never reaches the browser. Fallback if that proves
  brittle: the `hermes cron …` CLI. **First 5a task: a spike to confirm this works headless**
  (`hermes serve --skip-build` vs `hermes dashboard`).
- **Bot catalog = Hermes blueprints.** Built-in blueprints come from the API. Our developer bots
  (repo health, model sweep, map project, front-end audit, research digest) are a Hermes plugin
  that calls `ctx.register_automation_blueprint`. Its source lives in this repo (`hermes-plugin/`)
  and is installed into Hermes' plugin directory.
- **One-click runs** (no schedule) still go through the bridge's ACP run engine, so approvals
  stay live.
- **Inbox** draws on cron run history (`/api/cron/jobs/{id}/runs`, `~/.hermes/cron/output/`),
  finished bot runs, and cron failure incidents.

## Goal

Turn the Command Center from "a place to supervise runs I start" into **a personal agent hub**:

- **ready-made bots** you launch with one click, no prompt typing;
- **background bots** on schedules that keep working when the dashboard is closed;
- an **Inbox** where results and anything needing you land, the way Meta's Muse "comes back
  when something changes or needs approval";
- **much more motion**: you can see what is running and where.

### How this differs from Muse (deliberately)

Muse runs in Meta's cloud VM and does errands like email, travel, shopping and payments.
This stays **local-first**:
- Hermes on your Mac, models through OmniRoute;
- every risky action goes through the existing approval gate;
- **no payments or purchases**;
- email and calendar only if you choose to authorize those connectors later.

## Core idea: a bot is a preset, Hermes does the work

A **bot** is a small, versioned file in the repo, `bots/<id>.yaml`:

```yaml
id: morning-briefing
name: Morning briefing
summary: What happened yesterday, what's waiting on me, what's broken.
trigger: { schedule: "30 8 * * *" }   # or manual, or both
target: all-projects                  # or: pick-project / a fixed allowlisted project
prompt: |                             # template; {project}, {date} filled in by the bridge
  Summarize Hermes activity since {since} ...
skills: [ai-memory-retrieval]
toolsets: [read-only]                 # unattended bots get the narrowest toolsets
model: null                           # default model unless pinned
output: inbox                         # inbox card, and optionally an ai-memory page
```

- **Manual run.** "Run" on a bot dispatches it through the existing run engine (ACP). It shows
  up in Mission Control like any run, with full approvals.
- **Scheduled bots** are registered as **`hermes cron` jobs** (`hermes cron create … --workdir
  … --skill … --deliver local`). They run even when the dashboard is closed, and history comes
  from `hermes cron runs`. **We don't write our own scheduler.**
- **Unattended safety.** Scheduled runs inherit Hermes' `approvals.cron_mode: deny`, so a
  background bot can never run a dangerous command. Work that needs approval becomes an **Inbox
  item** with "Run this interactively", which reopens it in Mission Control with the gate live.
- **The Inbox** is the assistant's "come back to me" surface: finished reports, failures (cron
  incidents), and proposals that need a decision.

## v1 bot catalog (premade, no prompt needed)

| Bot | What it does | Uses | Writes anything? |
|---|---|---|---|
| Morning briefing | Yesterday's sessions, open handoffs, failed cron jobs, model health, as one digest | state.db, ai-memory, cron history, OmniRoute | Inbox card only |
| Repo health | Per project: git status, test run, outdated deps, TODO/FIXME count | Hermes terminal (read/test only) | report |
| Map this project | Builds a code knowledge graph and opens it in an animated graph view | **graphify** (local AST) | `.hcc/graphs/<project>/` |
| Front-end audit | Checks a project's UI against Front-End-Checklist + web-design-guidelines | **Front-End-Checklist** rubric | report |
| Web research digest | Crawls saved URLs/topics, summarizes into a memory page | **crawl4ai** (local library) | ai-memory page |
| Handoff triage | Reviews open handoffs, proposes next steps, drafts resume prompts (never sends) | ai-memory | drafts |
| Model sweep | Pings top models, runs the 15k tool test on the default, alerts on regressions | OmniRoute | report |
| Agent lookout | Shows Claude Code and Codex sessions on this Mac, and which are waiting on you | local session files (idea from **agent-lookout**) | nothing |

## Motion (the "more animated" ask)

Motion stays inside the chosen Signal Box world, so it explains *what is happening* rather than
decorating. One motion grammar, four moves:

1. **Trains travel.** Every running bot or run is a train that moves along its track between
   block sections (dispatch, think, tools, gate, done). It's a spring slide, transform only.
   Background bots get their own **freight lane** under the live runs, so you see bots working
   while you do something else.
2. **Signals change.** A red "held for you" aspect lights with a soft glow pulse. Clearing it
   crossfades to green, then off.
3. **Departure board.** The Bots view lists scheduled bots as a station departures board.
   Next-run times and statuses use a **split-flap flip** when a value changes, never on a loop.
4. **Arrival.** A finished run fills its last section with a clip-path sweep, then settles into
   the struck "ended" line form. Its report slides into the Inbox.

Rules (from the emil-design-eng and animate skills):
- transform, opacity and clip-path only;
- interruptible CSS transitions or WAAPI, no animation on keyboard-driven actions;
- reduced motion means no travel, only fades;
- nothing animates continuously except work that is actually running.

## New and changed surfaces

- **Bots** (new view, ⌥6). Departure board, Run now, schedule on/off, last result, history.
- **Inbox** (top-bar drawer + ⌥I). Reports, failures, proposals; mark done; "run interactively".
- **Diagram strip.** Adds the freight lane and the travel animation.
- **Graph view** (inside Projects). The graphify output as an interactive graph.
- **Assistant home** (later phase). Ask in plain words ("brief me", "map quantlab"), and it
  picks the bot or starts a run.

## Integrations: what each linked repo becomes

| Repo | License | Plan | Notes |
|---|---|---|---|
| [crawl4ai](https://github.com/unclecode/crawl4ai) | Apache-2.0 | **Use as a local Python library** in the research bot | No Docker here. Self-hosting needs none of their keys. The key you pasted is for their **cloud**, which sends URLs and content to a third party, and it's now exposed in chat: rotate it. |
| [firecrawl](https://github.com/firecrawl/firecrawl) | **AGPL-3.0** | **Defer** | Self-hosting needs Docker (not installed); crawl4ai covers the same job. |
| [graphify](https://github.com/Graphify-Labs/graphify) | Apache-2.0 | **Map this project** bot + graph view | `uv tool install graphifyy`. Code mapping is local; docs/PDF passes call an LLM (route via OmniRoute or skip). Output goes under `.hcc/`, not into your projects. |
| [agent-lookout](https://github.com/Olanetsoft/agent-lookout) | MIT | **Borrow the idea**: a read-only "other agents" lane | Don't run their app or answer other agents' prompts. Reuse the Claude archive scanner Codex built, plus Codex session files. |
| [ponytail](https://github.com/DietrichGebert/ponytail) | MIT | **Optional skill** for coding bots ("write less code") | Your standing rule is curated skills only, so this is your call. |
| [Front-End-Checklist](https://github.com/thedaviddias/Front-End-Checklist) | MIT | Rubric for the **Front-end audit** bot, and for our own Stage 4 checks | Vendor the checklist items with attribution. |
| [meta-n](https://github.com/minnesotanlp/meta-n) | MIT | **Later "Lab"**, not core | A research harness that executes code its own agent generates. It needs OpenRouter/Azure keys and Docker for several benchmarks. If we use it, it runs isolated, opt-in, and never on your projects. |

## Phasing (each phase ends with a review, like Stages 1–4)

- **5a: Bot engine + motion.**
  - Backend: a `bots/` registry, manual runs through the run engine, scheduled bots via
    `hermes cron`, and an Inbox fed by run and cron results.
  - Frontend: the Bots view (departure board), the Inbox drawer, and the freight lane plus the
    travel animation.
  - First three bots: **Morning briefing, Repo health, Model sweep** (no new dependencies).
- **5b: Integrations.** graphify (Map this project + graph view), crawl4ai (Web research
  digest), the Agent lookout lane, and the Front-end audit bot.
- **5c: Assistant home.** Plain-language requests routed to bots or runs. Email and calendar
  only if you authorize those connectors, with approval on every send.
- **5d: Lab.** meta-n experiments, isolated.

## Before 5a starts

- **Commit Codex's current work as a baseline.** About 20 changed or new files are uncommitted:
  views 3–5, the skills/audit/archive backend, DESIGN.md, README, scripts. That gives Stage 5 a
  clean diff.
- Run the existing test suites and a quick live check, so Stage 5 starts from a known-good state.
