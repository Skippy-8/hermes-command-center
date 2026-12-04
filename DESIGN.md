---
name: "Hermes Command Center"
description: "Signal Box: a dense, keyboard-first local supervisor."
colors:
  background: "#141a18"
  foreground: "#dce3df"
  panel: "#0f1412"
  card: "#1a2220"
  card-foreground: "#dce3df"
  popover: "#1c2421"
  popover-foreground: "#dce3df"
  primary: "#f2f5f3"
  primary-foreground: "#111614"
  secondary: "#222c29"
  secondary-foreground: "#dce3df"
  muted: "#1e2724"
  muted-foreground: "#93a19a"
  accent: "#26312d"
  accent-foreground: "#eef2f0"
  destructive: "#e5484d"
  border: "#2b3531"
  input: "#34413c"
  ring: "#c9d3ce"
  track: "#5d6b65"
  set: "#f2f5f3"
  occupied: "#e8a33d"
  clear: "#3fb46f"
  danger: "#e5484d"
  describer: "#0b0e0d"
typography:
  title:
    fontFamily: "-apple-system, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
  body:
    fontFamily: "-apple-system, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "13px"
  label:
    fontFamily: "-apple-system, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "12px"
    lineHeight: "16px"
  control:
    fontFamily: "-apple-system, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: "20px"
  data:
    fontFamily: "ui-monospace, \"SF Mono\", Menlo, monospace"
    fontSize: "12px"
    lineHeight: "16px"
  context:
    fontFamily: "ui-monospace, \"SF Mono\", Menlo, monospace"
    fontSize: "11px"
rounded:
  sm: "4px"
  gate: "6px"
  md: "6.4px"
  lg: "8px"
  pill: "32px"
spacing:
  1: "4px"
  2: "8px"
  3: "12px"
  4: "16px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "0 10px"
    typography: "{typography.control}"
  button-outline:
    backgroundColor: "rgb(52 65 60 / 0.3)"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "0 10px"
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.secondary-foreground}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "0 10px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "0 10px"
  input:
    backgroundColor: "rgb(52 65 60 / 0.3)"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "4px 10px"
  badge-outline:
    textColor: "{colors.foreground}"
    rounded: "{rounded.pill}"
    height: "20px"
    padding: "2px 8px"
  approval-gate:
    backgroundColor: "color-mix(in srgb,var(--danger) 8%,var(--background))"
    textColor: "{colors.foreground}"
    rounded: "{rounded.gate}"
    padding: "10px 12px"
  tool-row:
    height: "32px"
    textColor: "{colors.foreground}"
  reasoning:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.sm}"
---

# Design System: Hermes Command Center

## Overview

**Creative North Star: "Signal Box"**

Signal Box is a dark, flat instrument panel for supervising local agent work throughout the day. Deep green-grey surfaces, off-white ink and hairline seams keep a dense interface calm; amber identifies activity and red makes work awaiting permission unmistakable.

Task and project carry identity. Headcodes, paths, tool arguments and tabular counters support inspection without competing with the task. The visual system prioritizes truthful state, keyboard access and deliberate action.

**Key Characteristics:**
- Dense desktop workspace with stable seams and independently scrolling panes.
- Task/project primacy and compact, literal activity states.
- Tools-first inspection, prominent approval gates and restrained motion.

## Colors

The normative frontmatter preserves the exact source palette from `frontend/app/globals.css`; prose names describe its operational roles.

### Primary

- **Signal white** (`primary`, `set`): primary actions and the strongest signal ink; `primary-foreground` supplies dark button text.
- **Occupied amber** (`occupied`): activity signals, the Hermes mark, caret and search/selection emphasis.

### Secondary

- **Held red** (`danger`, `destructive`): approval borders, held signals and destructive/error semantics.
- **Permission clear green** (`clear`): literal “Permission sent” feedback for 1500ms following an authoritative delivered allow response; the row then returns to actual activity.

### Neutral

- **Green-grey ground** (`background`), **recessed panel** (`panel`) and **container** (`card`): persistent flat surfaces.
- **Raised overlay** (`popover`): dialogs, menus and inspection sheets.
- **Off-white ink** (`foreground`, `card-foreground`, `popover-foreground`, `secondary-foreground`) and **bright accent ink** (`accent-foreground`): readable operational content.
- **Muted sage** (`muted-foreground`): metadata, paths and ended rows. `muted`, `secondary` and `accent` provide quiet state surfaces.
- **Seam** (`border`), **field stroke** (`input`) and **focus ink** (`ring`): boundaries and keyboard focus.
- **Track grey** (`track`): idle/ended signal strokes and selected-row inset edge. `describer` retains the source's darkest utility token; no new component role is asserted for it.

**The Signal Rule.** Use danger red for held work and clear green for brief permission-delivered feedback. A permission response does not make a running task complete.

## Typography

**Body and heading font:** system sans, using the frontmatter stack. **Label/data font:** system mono for headcodes, arguments, paths and counters. No downloaded font is required.

The compact hierarchy relies on weight and contrast rather than display-sized headings: pane titles are 13px/600, workspace body is 13px, secondary labels are 12px, regular controls are 14px/500, tool payloads are 12px mono, and context counters are 11px mono. Small controls use 12px or 0.8rem labels. Global numeric rendering is tabular.

**The Data Rule.** Use tabular numerals for latency, context, token and time counters; reserve mono for data and operational handles.

## Layout

Desktop only, minimum 1440px. The frame occupies 100dvh with a 56px navigation rail, a 44px toolbar and a bounded current-activity region (230px maximum height). The remaining workspace scrolls within panes rather than moving the entire frame.

Mission Control initializes a resizable 40% conversation / 60% activity split, with respective minimums of 28% and 35%. No persistence of that split is implemented. Pane headers have a 42px minimum height. Common inset rhythm is 12px vertically and 16px horizontally; the composer uses 12px 16px 16px. The approval stack remains outside the trace scroller and is capped at half the pane height.

Activity rows use six aligned columns: signal, flexible task, project, current state, secondary headcode and bounded context usage. The selected task adds path/transport/model detail without expanding every row. Held runs sort ahead of running, idle and ended runs; selected historical runs remain inspectable.

Memory uses a fixed 45% handoff / 55% search split. The search pane includes an independent source preview occupying 42% height with a 180px minimum. Drawers are 600px wide. Projects uses a 280px allowlisted-folder sidebar beside session history. Models divides catalog and test panes 64% / 36%; Skills & Privacy divides boundary evidence and installed skills 52% / 48%. Catalogs scroll independently, and tables keep their header visible with right-aligned numeric columns. There is no tablet or mobile breakpoint adaptation.

## Elevation & Depth

Persistent surfaces use tonal layering and one-pixel seams. Selected activity rows add a one-pixel inset track-grey outline. Tool and handoff inspection drawers explicitly remove the inherited sheet shadow; overlays dim with black at 10% and disable backdrop blur. Supporting library popovers/dialogs retain their own utility elevation; this is not a global prohibition on all shadows.

**The Seam Rule.** Separate persistent workspace surfaces with hairline borders and tonal steps; keep the inspection drawer shadowless.

## Shapes

Workspace panes and rows are square and seam-led. Inputs and regular buttons use the base 8px radius; small buttons use the derived 6.4px radius, approvals use 6px and reasoning groups use 4px. Badges are compact pills. Signal geometry carries state alongside words: held is a solid red circle, live has a dashed amber outline, idle has a grey circle and ended has a thin grey line.

## Components

### Buttons and fields

Primary buttons use signal-white fill and dark ink. Outline, secondary and ghost variants carry supporting actions; the approval's deny option uses the primary variant, with offered allow options outlined. Regular buttons/inputs are 32px high; small and extra-small buttons are 28px and 24px. Fields use the input stroke and a translucent input fill. Disabled controls dim and cannot receive pointer actions; invalid fields use destructive feedback. Input groups derive disabled surface and opacity from the actual disabled nested input or textarea, alongside focus-visible and invalid state matching.

Keyboard focus uses a visible ring; global focus-visible outlines are 2px with 2px offset, with library controls adding their own ring/border treatment. Button state transitions take 120ms and active buttons scale to 0.97. Reduced motion removes that scale.

### Navigation and command palette

The fixed rail uses icon buttons, labels/tooltips and a secondary-filled active destination. All six destinations are live links: Mission Control, Memory & Handoffs, Projects, Models, Skills & Privacy, and Bots. The command palette opens with Command/Ctrl K and has no enter/exit animation; its accessible title and description live inside the dialog content. The skip link reveals on focus. Alt/Option 1 through 6 switch destinations in rail order and close the palette, Alt/Option I opens the inbox; slash focuses dispatch when not typing.

### Compact activity and context

Each row remains an action with visible selected styling. Task/project lead; a four-character headcode serves as a secondary handle. Context represents reported ACP used/size, clamped to the bar's range; missing usage is labelled “Context not reported.” The indicator does not animate. Brief green delivery feedback is local to its row; timer updates are isolated components rather than per-second full-workspace state updates. Text and thought SSE events batch per animation frame; lifecycle, tool and approval events flush immediately, including queued text, so held work remains timely in background tabs.

### Approval gates

A red border, lightly red-tinted ground, shield icon, literal heading, offered permission scopes, payload and expiry make pending gates prominent. Gates remain outside collapsed reasoning/tool traces. New approvals do not steal focus: Alt/Option A deliberately focuses a gate. Letter shortcuts apply only at the focused gate itself; Enter/D denies, A allows once and S allows the session when offered. Allow always opens explicit confirmation. Failed delivery keeps an actionable error visible.

### Tool traces and reasoning

Tools are 32px rows with title, ellipsized mono arguments and reported duration or an em dash. Selecting a tool opens its arguments/result sheet. Reasoning uses native details groups, initially closed; expanded text uses 13px with 1.6 line height. Tool inspection uses a sampled CSS spring for a 450ms entrance and ease-out for a 150ms exit. Only transform and opacity move; reduced motion removes translation while retaining fades and color feedback.

### Handoffs and memory

Handoffs are bordered rows with project, source/time, summary, questions, matched destination and review action. Search results show source paths and amber-highlighted matches; selection opens source text in the preview. “Review & draft” opens the shared drawer: destination, full prompt, replacement warning and explicit “Accept & prepare draft” action. Draft recovery is saved before consuming the handoff; acceptance prepares a composer draft and does not dispatch automatically. Loading, missing source, partial failure and bridge-down states are literal.

### Project catalog and history

The searchable sidebar leads with folder name and a truncated mono path; selection uses the shared muted fill. The detail header repeats the selected identity and offers “New task here.” A compact memory summary exposes an explicit project association, matched by name or handoff destination when possible; manual association applies only to the current view. The latest 100 read-only sessions show title/model, last activity, message count and token counts. History opens in the shared drawer with up to 500 messages and initially closed reasoning. Empty history, unavailable counts and sessions hidden by privacy remain explicit.

### Model catalog and testing

The searchable table puts the default first and pages through 50 models at a time. Selecting a row chooses the test target without changing the default. Context, ping and actual test measurements use tabular numbers; missing values say “Not reported.” Ping and the long-context tool-call test run only on demand. The test defaults to about 15,000 prompt tokens, accepts whole numbers from 1,000 to 120,000, and shows reported usage, timing, tool arguments and individual Pass/Fail checks. Default changes show the previous/current model and backup path. The shared provider and browser session storage retain the last change across navigation and reloads; “Restore previous” is enabled only when a previous model exists and the current catalog default still matches that change.

### Boundary evidence and installed skills

Fixed-target checks show a timestamp, evidence and an icon-plus-word status: Pass, Fail, Warning or Not verified. Warning and unknown remain distinct; warning/fail icons use amber, while unknown uses a question mark. The paired installed-skills list supports name/description search and Claude/Hermes source filtering, including nested installed skills. Source failures remain visible. Read-only skill previews use the shared drawer, disclose the 20,000-character preview limit when truncated, and offer no install/edit action.

### Bots, freight lane and inbox (Stage 5a)

The Bots view (Option 6) splits a departure board (58%) from the blueprint catalog (42%). Departures is a fixed-layout table: signal, bot and pinned project folder, cron schedule, next run, last run, and icon actions (run now, pause/resume, history, remove behind an AlertDialog). The catalog lists Hermes Automation Blueprints by category, Command Center developer bots first with an outline badge. Its setup drawer renders the blueprint's own slot schema as fields: time inputs, selects for enums and weekday presets, and delivery limited to the Command Center inbox or Hermes bot chat. Instruments (bridge-native bots such as the model sweep) sit under the departures.

Running background bots appear in the activity strip under **Background bots** as freight rows on the shared six-column grid. The live signal, bot name, project, "Running · N tool calls · m:ss", short job id, and a 190px sleeper track. The track's engine advances one 14px sleeper per tool call Hermes reports, wrapping after twelve. It never advances on time or guesses. When Hermes reports the run finished, the row shows "Finished · result in inbox" (white signal, white clip-path sweep across the track) or "Failed · see inbox" (red), then clears after about 9 seconds.

The Inbox (top-bar button with unread count, Option I) is a right drawer: a list of reports, newest first, over a reader. Bodies are untrusted plain text. Opening a report marks it read; Dismiss hides it from the dashboard only.

**The Event Rule.** Every motion answers "what just happened?" with a reported event:
- a run started (the freight row enters);
- a tool call landed (the engine advances);
- a run ended (the arrival sweep);
- a scheduled time changed (only the changed split-flap characters flip);
- the unread count rose (the count pops).

Nothing loops, nothing animates on first render, and reduced motion keeps only fades and colour.

## Do's and Don'ts

### Do:
- **Do** lead activity rows with the task and project, leaving headcodes secondary.
- **Do** keep pending approvals outside traces with literal options, payload and expiry.
- **Do** start reasoning groups collapsed and make tools directly inspectable.
- **Do** preserve visible keyboard focus, text/icon state cues and reduced-motion behavior.
- **Do** show actual context and source availability, including empty and error states.
- **Do** tie every animation to a reported event: tool-call counts, run start/end, schedule changes.

### Don't:
- **Don't** restore five-stage railway tracks or imply sequential completion estimates. The freight
  track counts reported tool calls; it is not a progress bar and never fills before the run ends.
- **Don't** turn the brief green Permission sent state into permanent run-success styling.
- **Don't** animate the command palette or continuously animate context progress.
- **Don't** add a mobile layout, decorative display font, raster texture or illustrative hero to this desktop supervisor.
- **Don't** claim pane sizes persist across reloads; this implementation initializes its split each mount.
