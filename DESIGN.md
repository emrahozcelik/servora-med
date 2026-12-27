---
name: OPNEX
description: Reliable, simple, and orderly product UI for mobile field action and desktop operational oversight.
---

# Design System: OPNEX

## Overview

**Creative North Star: "The Clear Field Ledger"**

OPNEX (platform name, formerly Servora-Med; rendered to end users under the installation's white-label identity, currently **Dünya Dental**; DECISIONS.md PROD-001) should feel like a carefully maintained field ledger translated into a modern product interface. Information is calm, structured, and immediately trustworthy. The surface gives staff enough guidance to act quickly on a phone while preserving the density managers need to oversee work on a desktop.

The physical scene is a field employee using a phone in a bright clinic corridor and a manager scanning approvals on a desktop during a busy workday. This requires a light-first, high-contrast system with restrained color, readable controls, visible focus, and no dependence on subtle translucency. Dark mode is not assumed; it can be designed later from measured need.

The reference blend is Notion's calm, Linear's order, and Apple's immediate interaction feedback. None is copied. The system explicitly rejects heavy ERP density, toy-like Trello color, sterile hospital software, vague Notion freedom, decorative Apple imitation, formal bank-software severity, social-media notification pressure, and desktop layouts shrunk onto mobile.

Motion energy is responsive: immediate press and state feedback, short transitions, and no entrance choreography. Direct-manipulation physics are reserved for a real gesture such as a mobile sheet or drawer. Business state never changes through momentum or decorative movement.

**Key Characteristics:**

- Restrained, light-first surfaces with one low-chroma mineral-blue accent
- Mobile action and desktop oversight as distinct responsive structures
- Structured density without small-font ERP compression
- Semantic color used only when it carries operational meaning
- Purpose-layered surfaces: cards, emphasis, and elevation are used when they clarify subject, urgency, or interaction
- WCAG 2.2 Level AA as a design and completion constraint

## Colors

The implemented palette uses warm, lightly tinted neutrals and a low-chroma mineral-blue accent. These values are the current baseline, not an immutable brand lock. A coordinated palette revision is allowed when it is performed through the canonical token contract, Ant theme mapping, contrast regression tests, and representative browser evidence. Screen-level one-off colors remain prohibited.

**Token source rule.** `servora-visual-tokens.ts` is the canonical implementation source for visual token values. DESIGN.md describes semantic intent and may show examples, but copied token values here MUST NOT become a competing source of truth. No token values change under this rule.

### Primary

- **Mineral Blue** (`--accent`, with `--accent-hover`, `--accent-soft`, and focus ring `--focus` defined in `servora-visual-tokens.ts`): Primary actions, current selection, and the smallest set of active state indicators.

### Neutral

- **Daylight Paper** (`--paper`): Main content background; softly tinted rather than pure white.
- **Quiet Canvas** (`--canvas`, over `--frame` page background and `--surface-hover` hover tint): Navigation, toolbar, and grouped-workflow background.
- **Graphite Ink** (`--ink`): Primary text; tinted rather than pure black.
- **Muted Record** (`--muted`): Secondary text and supporting metadata.
- **Soft Rule** (`--rule`, plus `--border-control` / `--border-control-hover` for interactive inputs): Borders and dividers that clarify grouping without boxing every element.

### Semantic

- **Critical Red** (`--error`, `--error-soft`, `--error-wash`): Errors and destructive outcomes only.
- **Delay Amber** (`--warning`, `--warning-soft`, `--warning-wash`): Warnings, lateness, and attention states only.
- **Confirmed Green** (`--success`, `--success-soft`): Successful completion and approval only.
- **Information Blue** (`--info`, `--info-soft`): Neutral informational state when the primary accent would imply action.

**The Concentrated Signal Rule.** Primary and semantic colors should clarify hierarchy, selection, urgency, and outcome without flooding the interface. There is no fixed percentage cap, but repeated saturated accents, decorative gradients, and color-only status remain prohibited.

**The Two-Channel Rule.** Color never carries status alone. Every priority, delay, approval, warning, and error also uses text, iconography, shape, or position.

**The No-Pure-Extremes Rule.** Pure black and pure white are prohibited. Neutrals retain a subtle relationship to the primary hue without becoming visibly blue.

## Typography

**Direction:** The implemented stack is `'Source Sans 3 Variable', 'Source Sans 3', ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`. The variable font is self-hosted through `@fontsource-variable/source-sans-3` (no CDN; `latin-ext` covers Turkish glyphs), with platform-native fallbacks. `servora-visual-tokens.ts` owns the canonical family string. Source Sans 3 replaced Plus Jakarta Sans on 2026-11-24 (owner choice): Jakarta's wide geometric forms and tight word spacing crowded dense Turkish text. The owner chose Source Sans 3 from a side-by-side render of Inter, IBM Plex Sans and Source Sans 3 on the job-detail guidance screen at 390 px; it is compact and open, so dense lists, numbers and dates stay legible.

**Character:** Clear and contemporary without feeling clinical, technical, or decorative. The family must remain highly legible in Turkish, dense operational lists, form labels, quantities, dates, and status metadata.

### Hierarchy

- **Display:** Reserved for rare empty-state or onboarding headings. Product screens do not use oversized marketing typography.
- **Headline:** Clear page identity with one decisive weight step above body text.
- **Title:** Section, JobCard, and panel titles that remain scannable in compact layouts.
- **Body:** Comfortable reading with prose capped around 65 to 75 characters; dense data may run wider when structure requires it.
- **Label:** Explicit form and control labels with sufficient size and weight. Placeholder text never replaces a label.
- **Data:** Tabular numerals for quantities, dates, counters, and time-sensitive operational values when supported by the chosen family.

**The Operational Scale Rule.** Type hierarchy is produced through size and weight, not uppercase decoration, excessive tracking, or display fonts in controls.

**The No-Small-ERP Rule.** Information density may increase on desktop, but body text, metadata, and controls never shrink merely to fit more columns.

## Layout

```yaml
layout:
  workspace-max: 68rem
  board-container-min: 68rem
  shell-sidebar-min: 64rem
  filter-collapse-max: 56rem
  mobile-max: 40rem
  board-viewport-fallback-min: 90rem
```

**Workspace.** Default operational content sits in a readable column capped near `{layout.workspace-max}`. The JobCard board may use a wider usable region when the board gate is open, but density must remain scannable, not ERP-compressed.

**Shell.** At `{layout.shell-sidebar-min}` and above, navigation uses a persistent sidebar. Below that threshold, navigation is mobile chrome (single top bar, bottom destinations, and one menu panel). The 768–1023 band intentionally keeps mobile chrome; there is no separate tablet shell in this contract. Layout decisions should prefer **usable content width** after chrome is accounted for, not raw viewport alone.

**Responsive structure.**

- **Mobile** (≤ `{layout.mobile-max}`): single column, bottom destinations, sheets for filters and create menus, list/card composition for jobs.
- **Tablet / mid** (through `{layout.filter-collapse-max}`): multi-column filter toolbars collapse early enough to prevent mid-band clipping (approximately 721–860px was a known failure band when collapse only happened at 720px).
- **Desktop shell** (≥ `{layout.shell-sidebar-min}`): sidebar + denser lists/tables.
- **Wide board:** prefer container query on the board region (`inline-size` ≥ ~`{layout.board-container-min}` to ~70rem). Fallback viewport gate: ≥ `{layout.board-viewport-fallback-min}`. Five equal Kanban columns must not open at 1024px with a sidebar.

**The Mobile Action Rule.** Phone layouts optimize one-hand JobCard action. Desktop layouts optimize manager oversight. Mobile is not a shrunk desktop board.

## Screen principles and screen types

Accepted in DECISIONS.md UI-007 (2026-12-01). These principles complement this
document, UI-001/003/005, the AppShell contract below (shell responsibility,
route identity and the return model) and the
[Connected Workflows UI/UX acceptance gate](docs/features/connected-workflows-ui-acceptance.md).
They do not replace any of them and they are not a reason to redesign an
accepted screen. A change made in their name keeps the accepted behavior,
layout gains and rendered evidence, or names the regression and gets explicit
owner approval first.

### Principles

| Principle | Rule | Existing reference |
| --- | --- | --- |
| Status-first | The user sees the current state and the most important fact before anything else. | Job detail header and status before lifecycle and requirements (UI-005). |
| Action-oriented | A command sits with the information group it acts on. Each group has at most one primary action. | `Müdahale gereken durum` region with its single `Görevi çözüme ulaştır` action. |
| Progressive disclosure | Secondary detail opens when needed. Required business facts and the primary action are never hidden behind disclosure. | Three-row Jobs intervention preview with the full Müdahale Merkezi behind it; `ContentCollapse`. |
| Context-aware | Content and commands follow the job type, lifecycle state and the backend-enforced role. The UI never offers what the backend denies. | Manager-only recovery form; Staff-only submission commands. |
| Connected navigation | The user moves between related customer, staff, product and job records without losing context, following the return model. | Müdahale Merkezi → Job Detail → return with focus restored. |
| Responsive composition | On mobile, components restack by importance; the desktop order is not shrunk. | The Mobile Action Rule; UI-005 work priority. |

### Decisions and user effort

Apply the [OPNEX principles](PRODUCT.md#opnex-genel-uygulama-ilkeleri) across the pattern catalog. Before choosing a [decision surface](#decision-forms), name the information or protection that each input supplies. Remove steps that add neither. Reuse the authorized record and show only enough context to decide.

| What the user contributes | Interaction | Example |
| --- | --- | --- |
| No new fact or decision | Enforce the rule in the owning service. Explain its effect inline when useful. Omit the acknowledgement box. | “Mevcut görüşme planları korunacak.” |
| One ordinary action | Name the result on the primary button. Keep a way out. Omit a one-item selector and a repeat confirmation. | “Yeni ziyareti planla” |
| A choice with different outcomes | Show actionable alternatives and their effects. Leave the decision open. Reveal only the chosen path's fields. | Offer to move an existing follow-up when appropriate. Keep its identity and show the date change. |
| A new fact or independent statement | Ask the person who knows it. Show known context once. Keep different sources distinct. | Show the sale and ask what was delivered. Payment alone cannot answer this. |
| A defined exception | Ask for the reason where the deviation occurs. Offer known reasons first and request detail only when needed. A reason cannot bypass a blocked action. | Ask why the suggested date changed only when the workflow requires it. |
| A material risk, independent approval or required consent | Show the affected record, impact and recovery limits before commitment. Preserve the specific authorization or confirmation even with one possible command. | Confirm an irreversible cancellation. Keep manager approval separate from staff submission. |

Use plain Turkish. Put the customer, task, date, owner and change ahead of internal mechanics. Keep useful business references visible and keep raw UUIDs, technical versions and command flags out of ordinary prompts. Where P-14 applies, show the actual stage and next responsible role. A suggestion, a preview and a confirmed result must be distinguishable.

On a failed save, explain the next safe action and preserve permitted edits, focus and return context. For an uncertain outcome, reconcile the original operation before offering another attempt. Never turn an unavailable lookup into an empty list or expose stale details after access is lost. Announce changes through existing feedback components and keep the decision usable by keyboard and touch.

If a deployed contract still requires the old inputs, follow the [compatibility rule](DECISIONS.md#opnex-decisions-and-user-effort). Hidden defaults, invented reasons and automatic attestations are prohibited.

### Screen types

Each screen type has its own composition. All of them share the tokens,
owned components, status vocabulary and feedback semantics in this document.
Modules use this shared language to build the workflow they need; they do not
copy one fixed template.

**Dashboard (Genel Bakış and operational overviews).** An operations center
for decisions, not a passive chart wall. The visual tone stays calm; the
action path stays strong.

- Order content by the viewer's role and need: what needs attention now and
  its count, the way into acting on it, then today's and upcoming work and
  workload, then performance and trends. A module, role or business need can
  drop or reorder sections; it does not invent sections without data.
- A summarized count uses the same scope, filters and permission boundary as
  the list or queue it summarizes. Selecting it opens that screen with the
  same scope and filters where the target supports them.
- Not loaded, failed, stale and a true zero are visibly different states. A
  missing value is never shown as 0.
- Counts and previews never reveal records the viewer cannot open.
- Metrics state their period and source; no fake hero metrics. An optional
  module dashboard is never the only path to core work.

**Standard list and operational queue.** Both use server-owned results and
counts, distinct loading, true empty, error and stale states, one row per
subject with one entry to the canonical detail, and mobile single-column cards
without horizontal task scrolling. They differ in purpose:

| | Standard list | Operational queue |
| --- | --- | --- |
| Purpose | Find and inspect records (customers, products, staff, jobs). | Resolve the records that need intervention. |
| Order | Search, filters and the sort options the screen offers. | The owning domain's accepted priority policy, for example JOB-015/JOB-016 for the intervention queue. The user does not re-sort it. |
| Row facts | Identity and the facts needed to recognize the record. | Status, risk or urgency, the relevant boundary or waiting age, and the source of the case. |

A queue's ordering policy belongs to its owning decision. It is not a default
for other lists, and a new queue gets its own accepted policy.

**Detail.** Shared visual language, domain-specific information hierarchy.
Every detail screen leads with the record's current state and the facts that
matter most for its domain, keeps actions in the section they affect, and
links related records instead of copying them.

- The JobCard detail keeps its accepted order (UI-005 and Job lifecycle
  guidance below): header and status, lifecycle guidance, responsibility, then
  requirements, records, notes and history. Other record types do not copy this
  order.
- Other details choose their own order from their domain. For example, a
  customer detail leads with identity, responsible staff and relationship
  history; a staff detail with working status, responsibilities and planning;
  a product detail with the informational catalog facts that DOM-004 allows.
  A future module defines its own hierarchy when its scope is accepted.

**Form or decision.** Follows the decision form rules below.

### Connected records

Connected navigation also governs how one module shows another module's data.

- Link to the canonical record and keep its identity, the owning module's
  permission check and the return context. A screen that shows another
  module's facts reads them through that module's contract.
- Do not copy another module's data into a second source of truth. A summary
  on a connected screen is a read of the owner, not a new record.
- Show only what the viewer may read. A disabled module or a denied record is
  omitted or explained, not revealed through counts or labels.
- Carry the context forward so the user does not search for it again. For
  example, a customer detail can show visits, sales and linked jobs the viewer
  may read, and a new visit planned from there starts with that customer.

### Decision forms

First apply [Decisions and user effort](#decisions-and-user-effort). A confirmation component is appropriate only when the action actually needs confirmation.

Pick the surface by the decision's shape:

| Need | Surface |
| --- | --- |
| Simple direct action | The existing button or command. |
| Short confirmation without input | `CompactConfirmationAction` |
| One command that needs a reason | `ReasonDialog` |
| One command whose consequences must be confirmed | `ConfirmationAction` |
| Alternatives, conditional fields or a broad consequence review | `ResponsiveFormDrawer` |
| An existing dedicated form page (for example follow-up creation) | Keep the page; adopt the content order below. |

Accepted workflow surfaces such as `JobWorkflowDialog` keep their behavior.
This table does not move an accepted surface; a change needs its own slice and
evidence.

A `ResponsiveFormDrawer` decision shows a context summary, native selection
when alternatives exist, only the applicable fields, an `İşlem sonucu` preview of
what changes and what stays, and one primary submit next to `Vazgeç`. Build on
it, the existing form controls, `WheelDateTimeField` and feedback components.
Do not add a generic decision form framework until a concrete producer and
consumer need is shown.

Every decision surface follows these rules. Domain rules (for example
JOB-014's request dispositions) stay with their owning decisions.

- A recommendation is not a command. A suggested option is never applied
  automatically, and a destructive option is never preselected.
- A preview is not a receipt. The preview comes from server rules or is
  labelled as an estimate, and never claims an effect the command does not
  perform. Only the server's confirmed result is shown as done.
- When server data changes while the form is open, keep the user's valid
  input and ask for a renewed review if the decision may no longer be valid.
  Do not switch the decision automatically.
- On a version conflict, keep the valid input, show the fresh state and ask
  the user to review it. Do not retry or retarget the write automatically.
- Pending, definitive error, conflict, unknown write outcome, success with a
  stale read and loss of access after commit are distinct states. An unknown
  outcome is never resent automatically.
- Confirmed success, neutral acknowledgement or rejection, warning and error
  use distinct text, icon and semantic color.
- Workflow stages stay separate. For example, recording a meeting outcome does
  not create the follow-up job: the follow-up plan is proposed when the job is
  submitted for review and created on manager approval (JOB-008).

### Outcome preview rollout candidates

The 2026-12-01 form review found that the decision pattern already exists in
several screens. The targets below are candidates, not accepted
implementation. Each needs its own slice, acceptance and rendered evidence.

| Order | Screen | Candidate |
| --- | --- | --- |
| 1 | Calendar job plan edit | Before saving, show the old and new staff and time, the duration kept and the expected assignment effect. |
| 1 | Linked follow-up job creation | Summarize the job to be created and its source link in one `İşlem sonucu` section. |
| Later | Staff offboarding transfer | Summarize which jobs move to whom and which assignments end before the final confirmation. |
| Later | Duplicate customer review | Align the decision area and result presentation with the recovery standard. |
| Later | Manager approval and revision | Decision presentation may improve; evaluate first whether an extra step helps a frequent approval. |

The current customer detail has no activate/deactivate decision; its
responsible staff member changes through the general information form. Do not
design from an assumed customer status decision.

## Pattern catalog

Accepted in [UI-009](DECISIONS.md#ui-009-opnex-ui-pattern-catalog) by the product
owner on 2026-12-05, based on the owner-approved structure in
[UI-STANDARD-001 / S1](docs/backlog/2026-12-03-opnex-ui-pattern-catalog.md).
The rules in this section apply to new and changed UI; existing accepted
sections and feature contracts remain binding alongside them. The catalog is the single
location for cross-screen pattern selection; the sections it references still
own their detailed tokens, interaction and shell contracts.

[Wave 1 schematic visual references](docs/ui/pattern-catalog/wave-1/README.md)
illustrate the five cards for review; they are not normative measurements,
rendered application evidence, or a substitute for the owning contracts.

### Catalog use, readiness and evidence

- Compose by screen type (UI-007): choose a pattern for each applicable region,
  not a universal page template. Reuse a compatible owned component or CSS
  contract; do not create a new component to satisfy a card. If no card exists
  yet, follow the applicable existing accepted contract. If neither covers a
  needed new pattern/variation, propose it and get owner approval before
  implementing the affected design; independently authorized work can continue.
- **Status and readiness are separate.** An accepted card specifies design
  intent, not proof that a component/guard is ready. Existing accepted
  implementations and feature-specific variations stay in place until an
  individually authorized migration or supersession. Candidate adapters
  become required only after their tests, deterministic fixture entry,
  relevant real AppShell consumer evidence and owner readiness approval.
  Record observed drift as AUDIT, not as an automatically approved exception
  or an instruction to redesign. No new React Button abstraction, generic
  form/filter/workflow engine, UI framework or dependency.
- **Evidence.** UI-001, [UI-003 rendered evidence](docs/ui/visual-review-workflow.md)
  and stricter [Connected Workflows gates](docs/features/connected-workflows-ui-acceptance.md)
  always apply. For local screen-only changes use UI-003's applicable
  baseline/affected cases (including text/reflow and interaction); for
  structural layout, shared UI and navigation/shell changes use the seven
  modes (320 × 800, 390 × 844, 768 × 1024, 1440 × 900 CSS px, 200% text,
  calibrated 400% reflow equivalent and reduced motion) on relevant actual
  consumers and representative component variants. A stricter feature
  role/state/evidence gate wins. Test real touch/keyboard, accessible names,
  focus, target/occlusion, long Turkish text, reflow and relevant
  loading/empty/error/stale/disabled states. A fixture is supplementary,
  not actual AppShell or assistive-technology/device acceptance.
- **Protection, not blanket retrofit.** S3 inventories actual route × role ×
  module and pattern uses. S4 adds approved deterministic pattern fixtures
  under `web/scripts/` (real providers/tokens/CSS, synthetic data, no production
  route or dependency), measurable guards and a scoped ratchet; S5 separately
  hardens or adds owned components, one approved primitive per slice; S6
  migrates authorized consumers incrementally. The S4 ratchet may block new
  parallel implementations but cannot require a not-ready S5 component.
  Activate readiness-dependent guards with the implementing slice. The
  [reviewed P-05/enforcement input](docs/backlog/2026-12-03-ui-standard-001.md)
  §6.1, §6.3 and §8 specifies E0-L/E0-F, red/green proof, selector/use-site
  ratchet scope and staging; it is implementation planning, not a second
  design authority. Do not use path-wide allowlists for monolithic styles.css
  or blanket-ban legitimate table/calendar scrolling; include equivalent
  logical overflow/shorthand forms only where reliably attributable to
  the owned control pattern. No automatic CI integration or new fixture
  is authorized by this document.
- **Closure and exceptions.** Every accepted owner correction is recorded as
  existing-rule compliance, a proposed general rule or a feature-local
  exception. The implementing contributor cites source, owning contract and
  evidence; an independent reviewer verifies; the owner approves a new
  general rule or scoped exception (surface, reason, compensating behavior,
  evidence and decision link). Link a pending generalization/HOLD separately
  if needed; it cannot be applied elsewhere before approval. Do not record
  unverified legacy behavior as approved. Report the four PR fields:
  rule/scope + pattern IDs, component/exception, exact-source evidence,
  NOT_RUN/unresolved checks. Reading claims, a checklist and a green CI alone
  are not visual acceptance. No exception may waive accessibility, domain
  authorization, data safety or existing stricter gates.
- **Signature patterns.** An owner-designated signature retains its accepted
  form, semantics and placement. Codification does not redesign it; changes
  and extension to other workflow types need a named owner decision.

### Pattern selection by screen and region

**General** rules apply to new and changed UI. **Measured** rows describe the
listed pilots only. An existing component may be reused where its contract fits.
**Review** means the change is outside the main baseline. **Protected** keeps
the existing signature. See the [program record](docs/backlog/2026-12-12-ui-009-standardization-roadmap.md)
for delivery history. Each test link covers a representative behavior.

| Screen or region | Scope | Rule and existing owner | Boundary or open check | Test and evidence |
| --- | --- | --- | --- | --- |
| Commands on forms, rows and detail pages | P-01 · General | One primary action per responsibility region. Use the Button CSS contract and place the action near its consequence. | Preserve role restrictions and P-14 placement. | [Mobile priority](web/tests/job-detail-mobile-priority.test.tsx) · [Closeout](docs/backlog/2026-12-08-ui-009-p01-closeout-review.md) |
| Forms and decisions | P-02 · General | Keep validation, focus and draft recovery together. Use `ResponsiveFormDrawer` for compatible drawers. | Four measured slices. Native date exceptions remain under P-12. | [Focus](web/tests/responsive-form-drawer-focus.test.tsx) · [Closeout](docs/backlog/2026-12-12-ui-009-p02-overlay-focus-plan.md#owner-closeout--13-december-2026) |
| Page identity and return | P-03 · General | Use `PageHeader` and the resolved route identity. Validate return context. | Keep report navigation below the heading. NAV-200 remains separate. | [Header](web/tests/page-header.test.tsx) · [Five surfaces](docs/evidence/ui-009-p03/README.md) |
| Customer, staff and job lists | P-04 · Measured | Keep domain rows, separate commands and `ServoraListPagination`. | Three pilots. Jobs use the title link. Other queues and bulk actions remain outside scope. | [Pagination](web/tests/pagination-standard.test.tsx) · [List pilots](docs/evidence/ui-009-p04/README.md) |
| Routes, panels and quick filters | P-05 · General | Choose `RouteNavStrip`, the `SettingsTabs` panel branch or `PressedFilterStrip` by intent. | Preserve Jobs quick views and schedule semantics. Raw Ant `Tabs` is prohibited. | [Import boundary](web/tests/antd-boundary.test.ts) · [Closeout](docs/backlog/2026-12-06-ui-009-p05-packet.md) |
| Customer and job filters | P-06 · Measured | Separate draft and applied criteria. Use `FilterSheet` for dense compact filters. | Two pilots. The temporary overdue date draft is an accepted P3. P-06.5 governs typing. | [Sheet](web/tests/filter-sheet.test.tsx) · [Filter pilots](docs/evidence/ui-009-p06/README.md) |
| Search across modules | [P-06.5](#p-065--live-search) · General | Update matches while typing with `ListSearch` or the domain selector. | Selection stays explicit. Advanced criteria may still require Apply. | [Search boundary](web/tests/live-search-boundary.test.ts) · [Journeys](docs/evidence/ui-009-p065/README.md) |
| Loading, empty, stale and denied states | P-07 · Measured | Use `ResultState`, `EmptyState` and `LoadingSkeleton` for the affected read. | Four slices. Unknown counts stay distinct from zero. | [States](web/tests/result-state-adapters.test.tsx) · [Journeys](docs/evidence/ui-009-p07/README.md) |
| Feedback and confirmation | P-08 · Measured | Match consequences to `ConfirmationAction` and feedback to `useAppFeedback`. | Preserve notification scope changes and recovery. Device checks remain open. | [Notifications](web/tests/notification-center.test.tsx) · [Review](docs/evidence/ui-009-p08/final-review/) |
| Meeting, customer, sale and staff details | P-09 · Measured | Lead with decision facts. Reuse `RecordDescriptions` or disclosure where compatible. | Four pilots retain domain order and draft behavior. | [Details](web/tests/ui-009-p09-detail-sections.test.tsx) · [Measurements](docs/evidence/ui-009-p09/README.md) |
| Overview and report summary | P-10 · Measured | Give `MetricStatistic` values their role, period and drill-in context. | Preserve partial reads and server counts. | [Overview](web/tests/overview-page.test.tsx) · [Record](docs/backlog/2026-12-16-ui-009-p10-dashboard.md) |
| Job list, Intervention Center and job detail | P-11 · Measured | Keep status and priority distinct with `StatusChip` and `PriorityChip`. | Preserve independent risk and attention signals. | [Chips](web/tests/status-priority-chips.test.tsx) · [Record](docs/backlog/2026-12-16-ui-009-p11-signals.md) |
| Scheduling, sale customer selection and new customer phone | P-12 · Measured | Keep `WheelDateTimeField`, `CustomerSearchSelect` and `PhoneInput`. | [F39/F40](docs/backlog/2026-12-12-p12-native-date-time-keyboard-follow-up.md) remain NOT PASS in four WebKit cases. Installed Safari with a physical keyboard is open. | [Date field](web/tests/wheel-datetime-field.test.tsx) · [Record](docs/backlog/2026-12-16-ui-009-p12-inputs.md) |
| Staff analysis, weekly report and standalone sale | P-13 · Measured | Group period controls, pair weekly facts and keep sale guidance beside the relevant field. Reuse existing page owners and tokens. | Three pilots only. No global density change. | [Period test](web/tests/staff-performance-report.test.tsx) · [P-13 evidence](docs/backlog/2026-12-16-ui-009-p13-rhythm.md) |
| Job lifecycle | P-14 · Protected | `WorkflowSteps` shows the domain-owned phase and journey. | Read-only signature. Extension requires an approved lifecycle mapping. | [Presentation](web/tests/job-workflow-presentation.test.ts) · [Signature record](docs/backlog/2026-12-13-ui-009-wave-1-closeout.md) |

### P-05 — View selection and control strips

**Status/intent.** Accepted general pattern (UI-009) from reviewed UI-STANDARD-001
D01–D10 and US-03–05, with existing UI-005, UI-007,
[Segmented controls](#segmented-controls) and
[Filter Bars, Search & Pagination](#filter-bars-search--pagination) retained.
Select one of peer views, routes, filters or presentation choices. Choose
semantics first, geometry second; not a place for business commands (P-01)
or arbitrarily long option sets.

| Intent | Semantic contract | Owner and scope |
| --- | --- | --- |
| Switch actual peer content panels | Named tablist/tab/tabpanel; stable relationships, selected state, roving focus; horizontal Left/Right/Home/End; Enter/Space for manual activation; Up/Down for page scroll unless vertical orientation | Use the existing `SettingsTabs` panel branch with `panelId` in Intervention Center. Keep a single interactive target per tab. |
| Navigate canonical destinations / view membership | Named nav with real links and appropriate aria-current; normal link behavior incl. modifier-click, history | Settings routes use `RouteNavStrip`. Preserve the separate Jobs and report navigation contracts. |
| Quick filter of the same result set | Named pressed-button group, or radio group for a genuinely single-choice field; exposed selected state | Use `PressedFilterStrip` for compatible pressed filters. Preserve the existing Center group. |
| Small exclusive mode or period | Named, accessible single-choice semantics, visible label; responsive vertical alternative where needed | IconSegmented. Custom-period action may be distinct; audit ReportDateRangeForm's mixed preset/custom state before changing it. |
| Larger option set / field / advanced filters | Labelled native select or owned combobox, form validation and draft/apply as appropriate | FormControl / ServoraSelect / WheelDateTimeField / FilterSheet. No endless control strip. |
| Suggested schedule time or slots | Named selection/button group, valid availability/disabled state and day grouping | ScheduleQuickControls / AvailableSlotsNotice; preserve grouping and domain constraints; consolidation is AUDIT. |

**Anatomy and behavior.** Eligible compact peer controls use a single
localized horizontally scrolling row; keep the primary search accessible and
dense multi-field filters in the existing FilterSheet. Desktop prefers one
row if usable width permits; deliberate wrap/stack/alternate owned selection
is allowed for readable long labels, 200% text, reflow and accepted
feature-specific contracts. Tabs, nav and filters remain page composition
below PageHeader (P-03). A strip is non-sticky by default; a sticky
operational need requires a measured, owner-approved exception. Do not
create document-level horizontal task scrolling or tiny targets. Selection,
focus and manual scroll are separate: on initial selection, explicit
activation, keyboard focus or validated return reveal a hidden target by
the minimum necessary distance including indicator/focus clearance; do not
scroll an already visible target. Passive layout/content changes update
measurement independently; preserve manual scroll, do not snap back or move
DOM focus on passive resize/background selection. Reveal a genuinely focused
or explicitly restored target only when needed. Show an unobtrusive cue
at each edge that hides choices, no cue when all fit; cues cannot intercept
hit targets, hide names or rely on color alone. Do not infer RTL support.

**Content/state.** Short Turkish task labels; optional authorized count when
meaningful, e.g. `Tümü · 12` with intelligible accessible name `Tümü, 12 kayıt`
(verify label-in-name and AT behavior). An authorized real zero-count filter
is selectable and shows empty state; loading/error/unknown is not zero,
disabled/ineligible is not empty, and denied options/counts are not exposed.
View membership is not an applied filter; preserve its own reset semantics.
Canonical applied state and return context follow P-03. Do not invent counts,
change domain selection/order or leak another scope.

**Owned implementation.** [HorizontalControlStrip](web/src/ui/HorizontalControlStrip.tsx)
owns overflow cues and reveal behavior. [RouteNavStrip](web/src/ui/RouteNavStrip.tsx)
owns destination links and [PressedFilterStrip](web/src/ui/PressedFilterStrip.tsx)
owns pressed filters. [SettingsTabs](web/src/ui/antd/SettingsTabs.tsx) delegates
routes to the navigation strip and handles actual panels with roving focus.
Consumers retain query, route and selection state. Keep UI-005 Jobs quick-view
centering and P-03 [report navigation](web/src/reports/report-shell.tsx) below
the heading. Scheduling and availability remain separate.

**Evidence and guards.** The [P-05 closeout](docs/backlog/2026-12-06-ui-009-p05-packet.md#closeout--2026-12-06)
covers the adopted consumers. Check [overflow and reveal](web/tests/horizontal-control-strip-contract.test.tsx),
[route links](web/tests/route-nav-strip-contract.test.tsx),
[pressed filters](web/tests/pressed-filter-strip-contract.test.tsx) and
[panel interaction](web/tests/intervention-center.test.tsx).
Retain [Jobs geometry](web/scripts/jobs-control-surface-geometry.mjs) and
[006/B acceptance](web/scripts/rescue-006b-operations-acceptance.mjs).
E0-L protects #589 compactness under P-03 and E0-F keeps full acceptance.
Keep equivalent or stronger observable coverage when replacing selector checks.
The closeout covers adopted consumers only. Follow the catalog closure rule
for exceptions and retain UI-005 and feature-specific scope.

### P-01 — Action groups and command placement

**Status/intent.** Existing UI-007 action-oriented principle and [Button](#button)
CSS contract; accepted default composition (UI-009) for new/changed command groups.
A responsibility region has at most one primary action; separate independent
regions may each have their own. Put a command next to the fact or record it
affects; a link that only navigates is not a primary mutation. A command
that is not allowed by the backend is not offered.

| Region | Default anatomy / priority |
| --- | --- |
| Page header | Related short page action, not record mutations from other sections. Keep the valid return and short secondary page action on a compact row where readable (P-03); use one primary per region. Respect the single-create owner. |
| Responsibility / detail section | State and required consequence/context, then the nearby primary command; subordinate related actions follow in the same region. On compact screens prefer the meaningful command near the initial task. Do not pull a JobCard command above its signature strip (P-14). |
| Record row / card | One obvious canonical entry plus only genuinely useful permitted row-local commands. Keep the frequently used action discoverable; OPNEX has no owned overflow/menu component yet (no menu adapter in `web/src/ui/`), so keep permitted row-local commands visible; an accessible named overflow menu is an S5 candidate only after S3 evidence and owner approval, never a feature-local menu. Do not hide the sole operational action or make the whole card an interactive wrapper around buttons/links. |
| Search / toolbar | Search/selection belongs to P-05 and the filter contract; related operations are a separate named group. Do not mix unrelated record mutations with list filters. |
| Form / decision footer | One submit and a distinct cancel/return when applicable. For short horizontal LTR footers (`.form-actions` desktop `row`, `justify-content: flex-end`), prefer secondary/cancel then primary at inline end (e.g. `Vazgeç`, `Değişiklikleri kaydet`). At mobile widths (`<= 720px`), `.form-actions` defaults globally to `flex-direction: column; align-items: stretch;` (full-width controls in logical DOM and focus order, never `column-reverse`). Scoped `rem`-based rules (`@media (max-width: 40rem)` for `.product-form`, `.people-form`, `.offboarding-form`, `.job-create-form`; `@media (max-width: 30rem)` for `.sale-delivery-attempt-form`) are intentionally distinct from the `720px` global rule so they continue adapting when the browser default font size is enlarged (`20/24/32px`). Explicit special mobile horizontal groups (e.g. `.weekly-editor-actions.form-actions`) preserve their own `row` layout. Existing stacked footers remain accepted; no CSS visual reordering that breaks keyboard order. |

**Owned implementation.** Reuse current primary, secondary, destructive and
ghost CSS variants, content width and explicit btn-full/stacked exceptions;
shared surface/tokens and appropriate existing link/confirmation/feedback
components. No generic React Button wrapper. A shared layout primitive is
a candidate only if existing CSS/contracts cannot express the group, after
S3 evidence and separate owner approval (one tested component per slice).
Do not add a parallel feature-local `*-actions`/footer system to avoid a
compatible owned pattern. No fixed global button count or forced menu:
one primary per group, keep task-critical actions visible, justify
additional visible secondary commands by actual task and width.

**Behavior/content.** Name concrete actions in Turkish (`Görüşme sonucunu kaydet`,
`Kontrole gönder`, `Vazgeç`), not vague `Tamam` for a consequential
command; short visible labels by default. Icon-only needs an accepted
meaning and accessible name (existing search/filter and DrawerCloseButton
exceptions remain). Destructive variants and confirmation follow Decision
forms; do not use red as generic priority or make an irreversible operation
the default selection. Pending/disabled/unknown outcome must follow the
owning workflow and P-02; no duplicate write, phantom success, or invisible
keyboard focus. Preserve existing targets, visible focus, 200% text and
safe wrapping; full width is not the meaning of primary.

**Reference / guards / exceptions.** UI-007, [button contract](web/tests/ui-button-contract.test.ts),
[inline form action spacing](web/tests/inline-form-action-spacing.test.ts),
[single create tests](web/tests/page-create-action.test.tsx), [RESCUE-005/B](docs/evidence/rescue-005b-intervention-center/README.md)
and [ENG-A1](docs/evidence/eng-a1-meeting-drawer/README.md). Proposed S4
fixture: header, section, row, toolbar, footer, short/long Turkish labels,
enabled/pending/error, keyboard/focus and safe width/stacking; guard existing
CSS and actual geometry without brittle global button counts. No immediate
conversion of the existing action-group selectors; record domain-specific
groups and approved stacked/confirmation variants in S3 and maintain their
required evidence.

### P-02 — Form anatomy and decision surfaces

**Status/intent.** Codifies existing [Decision forms](#decision-forms),
[FormControl](#formcontrol), [Date and time input](#date-and-time-input-mobile-wheel),
UI-007 and feature safety; adds the accepted (UI-009) reusable anatomy for new/changed
create/edit forms. Pick a surface by decision complexity, not aesthetics.
Do not move an accepted page or dialog to a drawer merely to use this pattern.

**Anatomy.** A dedicated page or owned form drawer has: identity/title
and useful compact record context; meaningful field sections in domain
order; decision selection before its conditional inputs when applicable;
only relevant selected fields and field-level hints/validation; a consequence
preview for material multi-option/conditional/irreversible decisions
(`İşlem sonucu`, changes and non-effects); one P-01 footer with the concrete
submit and `Vazgeç` where appropriate; settled feedback/receipt with
valid next action. Simple CRUD need not fabricate a preview, and existing
workflow-specific order prevails. Mobile is a single-column reachable form
with required context/action retained and no nested horizontal task scroll;
desktop uses a readable form width and justified related-field columns
without changing logical reading/focus order. Prefer safe vertical scroll
over squeezing fields or hiding required business facts behind disclosure.

**Surface choice / owner.** Direct command for a simple action;
CompactConfirmationAction for short input-free confirmation; ReasonDialog
for one reason; ConfirmationAction for one consequence/irreversible
confirmation; ResponsiveFormDrawer for alternatives, conditional fields
or broad consequence review; existing dedicated page/JobWorkflowDialog
remains its owner. ResponsiveFormDrawer owns dialog/header/body/dismiss
and focus containment/restore; the child form owns submit/cancel (no
second drawer footer). FilterSheet/ResponsiveDrawer owns draft filter
apply/clear, not create/edit writes. WheelDateTimeField preserves the
native committed value contract and its own wheel sheet. Native select for
short static options, ServoraSelect for async/searchable datasets. Use
FormControl and shared DrawerCloseButton for the form modal header; do not
invent a new overlay, duplicate labels or second validation engine.

**Behavior/content.** Real labels (not placeholder-only), required indicators
and native/appropriate semantics, stable ids, associated hints/errors and
clear Turkish reasons; validation guides first invalid field/focus and
uses a meaningful form-level message for non-field errors, without
duplicated announcements. Only backend-eligible choices; destructive
choice not preselected. A suggestion is not a command, preview is not a
receipt, and the user's valid input survives recoverable conflict/refresh.
Do not silently switch choice, auto-retry/retarget or resend an unknown
write outcome. Distinguish pending, definitive error, conflict, unknown
outcome, confirmed success with stale read and access loss after commit;
lock duplicate submits/dismiss where the owning form contract requires,
restore focus safely, preserve role and server validation. Never simulate
success or merge distinct workflow stages (e.g. meeting result is not
follow-up creation). See the owning [Decision forms](#decision-forms)
for detailed safety and the existing wheel/overlay/feedback contracts.

**Unsaved input (UI-GUARD-001).** A form whose input exists only in the page
reports its state with `useUnsavedChanges` (`dirty`, `saving`, `unconfirmed`
or nothing) and a short label; it never blocks navigation, wires
`beforeunload` or opens its own leave dialog. The shared guard owns the one
router blocker, the native reload/close prompt and the leave confirmation,
which is a `ConfirmationAction` with the accepted copy for each state. The
form calls `saved()` when its save succeeds and `release()` right before a
post-save redirect, and chooses its record: the default (path and query)
when query parameters rebuild the screen, `samePathname` when they do not.
Do not register `saving` or `unconfirmed` unless the form really has those
states. A form that does not track dirty state yet adds that tracking first.
An overlay that contains focus yields to a later modal dialog through
`focusMovedToUpperModal`; the topmost dialog alone owns keyboard and focus.
See the [UI-GUARD-001 contract](docs/features/ui-guard-001/README.md).

**Reference / guards / exceptions.** [Manager recovery form evidence](docs/evidence/rescue-003b-manager-recovery-form/README.md),
[ENG-A1 meeting drawer](docs/evidence/eng-a1-meeting-drawer/README.md),
[recovery form tests](web/tests/rescue-003b-manager-recovery-form.test.tsx),
[confirmation](web/tests/confirmation-action.test.tsx) and
[wheel field](web/tests/wheel-datetime-field.test.tsx) tests. Future
S4 fixture variants: create/edit, required/optional, invalid field, long
copy, conditional options, preview, pending/conflict/receipt, dismiss
and focus return; actual app consumer evidence and domain mutation tests
remain separate and required. An audit may identify an incompatible
existing layout or overlay, but never authorize moving it or changing
business behavior. Do not create a generic schema/form/decision engine.

### P-03 — Page header, return and context

**Status/intent.** Existing UI-004, UI-007, [PageHeader](#pageheader),
[Return model](#return-model), [Context-return safety](#context-return-safety)
and [New job control](#new-job-control) remain authoritative; the accepted
(UI-009) compact composition and canonical-context defaults incorporate US-02/06/07
and D08/D09. A header identifies where the user is and gives the correct
return/page-owned action, not a second toolbar or business engine.

**Anatomy.** Desktop: one resolved semantic visible H1; hierarchical breadcrumb
only for meaningful nested routes, optional distinct valid contextual return,
purposeful description and page-owned related action in the header. Compact
shell (<64rem): MobileTopBar owns the visible title, PageHeader retains the
hidden semantic H1; nested routes have one contextual ReturnLink or valid
hierarchy fallback; root/list no decorative return. Prefer return and short
related page link on one visual row when readable (e.g. `‹ İşler` and
`Müdahale Operasyon Analizi` where the route contract permits); wrap/stack
safely for long names, 320px, text enlargement and reflow. No duplicated
visible title, filler eyebrow, extra brand/menu/create or repeated action.
Tabs/filter/nav are page composition below the header; P-14 follows the
header in the owning JobCard hierarchy. Preserve one primary create entry
per viewport **as defined by** New job control: desktop topbar contextual
registration/fallback, no duplicate desktop PageHeader create; mobile
global job create and existing distinct page-owned create controls stay
under that contract. Do not hide required content to hit a compactness target.

**Owned implementation / behavior.** PageHeader and AppShell consume one
resolved route identity; route registry owns hierarchy and title,
navigation model owns permissions/destination/home, page owns domain
data and commands passed into the header. Use existing canonical paths,
return validation and safe focus/history restoration. Hierarchy is
deterministic, breadcrumb never means entry history; contextual return is
ephemeral, validated, internal and access-checked, with hierarchy fallback.
Never make history.back() the explicit return contract. Shareable applied
view/list/report filters/date/scope live in the URL only when a named
journey requires addressability. Local transient drafts, disclosures,
validated location.state and existing identity/scope-scoped local return
keys own ephemeral state (record/focus/scroll); do not expose confidential
text, secrets or write intent, restore stale/unauthorized context, or
mass-convert local filters. Preserve reset, direct entry, reload, browser
Back/Forward, and valid explicit return in both directions. Explain a
recoverable invalid URL fallback where meaningful under the owning route
contract; a route required to reject stays rejecting.
Leaving a page with unsaved input is confirmed by the shared guard (P-02),
including browser Back/Forward and sign-out; a system redirect after access
or module loss carries `bypassUnsavedChanges()` and is never held, but a
later Back/Forward onto its history entry is. Session or identity loss
resets the shell and is never held.

**Content / first-screen.** Use canonical Turkish route names, specific
context-return labels and action names; avoid truncating required static
names or focus/target occlusion. A first-screen guarantee is scoped to a
named task/record, role/state/fixture and actual shell bounds (UI-005
and accepted RESCUE fixtures). Do not require every detail/dashboard/form
to fit or set a universal y coordinate. Compare same fixture and ready
state, 390 × 844 where applicable; protect accepted #589 first-action
clearance with an explicitly measured and owner-approved tolerance,
in addition to visibility and the compact row mechanisms. At 200%/400%
safe vertical scrolling is allowed.

**Reference / guards / exceptions.** [PageHeader](web/src/ui/PageHeader.tsx),
[context return](web/src/shell/context-return.ts), [route identity](web/src/shell/route-identity.ts),
[contextual create](web/src/shell/page-create-action.tsx);
[header](web/tests/page-header.test.tsx),
[route](web/tests/route-navigation.test.ts),
[context-return](web/tests/context-return.test.ts),
[page create](web/tests/page-create-action.test.tsx) tests,
[006/B follow-up](docs/evidence/rescue-006b-followup/README.md).
S4 E0-L proposal protects #589 compactness, visibility, same-row
return/analysis, two strips and representative authorized context
round-trip; E0-F retains existing full evidence. Establish repeatable
baseline/clearance and timing, owner tolerance, separate intentional
wrap/stack and visible-but-less-compact negative proof before enabling.
No tolerance or new test is claimed in S2. The owner approved the I-20
comparison on 2026-12-13. ReportShell places report navigation in a
labelled region below PageHeader and above the range controls. Keep
refresh status with the heading and retain existing section links,
date propagation and active selection. Contact primary status belongs
beside the name on desktop and the fields heading on compact layouts.
Job type may share the compact status row. Long record titles wrap and
must leave room to operate the page. See the [P-03 pilot](docs/evidence/ui-009-p03/README.md).
No new route-state framework or change to authorized data/workflow.

### P-14 — Operational Workflow Stepper (İş Yaşam Döngüsü Göstergesi)

**Status/intent.** Protected OPNEX signature (S1 decision 7). Codification
of accepted UI-005 and [Job lifecycle guidance](#job-lifecycle-guidance-detail-first)
only; no new behavior or lifecycle transition. Show the current operational
phase and the ordered journey in the JobCard; not a wizard, editable
progress percentage, navigation tabs or clickable commands. Other
workflows require their own accepted lifecycle mapping and placement;
existing WeeklyReportDetail remains a consumer under its own contract.

**Anatomy.** Directly below heading/status and before responsibility and
notices per UI-005 (2026-11-25). Below 64rem: one-row compact strip of five
connected markers plus ordinal/current label, e.g. `3 / 5 · Uygulanıyor`,
native disclosure opens the full vertical stepper. At/above 64rem: horizontal
five-column stepper where usable width permits; retain the existing
DESIGN.md compact vertical/reflow fallback, not a forced mobile disclosure
on desktop. Required context and primary command remain in their accepted
positions. JobCard phases: `Atandı` → `Kabul edildi` → `Uygulanıyor` →
`Yönetici kontrolü` → `Tamamlandı`. No copied JobCard order for other record
types (UI-007).

**Owned implementation / semantics.** [WorkflowSteps](web/src/ui/antd/WorkflowSteps.tsx)
(`.servora-workflow-steps`) with current domain-owned presentation adapter;
ordered screen-reader list always available, current `aria-current="step"`,
complete/current/upcoming/skipped/attention distinct text/icon state,
decorative markers aria-hidden, never color alone. Attention/revision
uses Delay Amber with `Dikkat gerekiyor` and its icon, never Critical Red
or Ant error. Do not invent completion percentages, treat skipped or
terminal cancellation as completed, let marker selection change state, or
replace server authorization/transitions with visual steps. Existing
disclosure keyboard, focus, 44px target guidance, reduced motion and reflow
remain. Preserve exact phase and state wording from the owning domain.

**Reference / guards / exceptions.** [JobDetail](web/src/JobDetail.tsx)
and [WeeklyReportDetail](web/src/jobs/WeeklyReportDetail.tsx);
[job workflow presentation tests](web/tests/job-workflow-presentation.test.ts)
and [job detail geometry](web/scripts/job-detail-mobile-priority-geometry.mjs)
already in smoke:responsive. Protect placement, compact row and desktop
non-collapsed presentation, actual first-screen action and attention/ordered
list semantics; S4 may add a deterministic reference fixture and missing
state/AT cases without altering existing behavior. Inspect expanded,
skipped/attention/terminal cases and the actual consumers under their
existing acceptance. New use or change to signature form/semantics/placement
needs explicit owner decision, comparative evidence and unchanged domain
authority; no redesign or new component authorized.

## Elevation and purpose-layered surfaces

Servora-Med uses layers according to purpose rather than enforcing flatness as an end in itself. Background tone and spacing remain the first tools for hierarchy, but cards, borders, tonal fills, and restrained shadows are allowed when they make a subject, deadline, action group, or selected state easier to understand.

Translucency and blur are not part of the base identity. A functional overlay may use subtle separation only after contrast and reduced-transparency fallbacks are defined.

**The Purpose-Layer Rule.** A layer must communicate at least one concrete distinction: a single subject, a grouped action, a selected item, operational urgency, or a true overlay. Decorative containers with no information role are prohibited.

**The No-Container-Stack Rule.** Card-inside-card and repeated framed wrappers remain prohibited unless the inner element is an independently actionable record and the responsive DOM remains understandable without visual nesting.

**Surface levels:**

```text
Canvas          → shell / page frame
Section         → broad content grouping without a mandatory border
Card            → one subject, metric, record summary, or action group
Emphasized Card → new, upcoming, attention, overdue, selected, or successful state
Raised Layer    → drawer, modal, popover, dropdown, sticky interaction layer
```

A subtle default card shadow is permitted when it materially improves separation from the canvas; it must remain tokenized and lighter than overlay elevation. Operational emphasis should usually combine tonal background, border, label/icon, and explicit text before increasing shadow.

Desktop job-list rows may remain flat when table/list scanning is superior. Dashboard widgets, calendar agenda entries, profile summaries, help categories, settings groups, and other independently understandable subjects may use Servora-owned Card adapters.

## Shapes

```yaml
rounded:
  control: 0.6rem
  button: 0.6rem
  chip: 999px
  raised: 0.75rem
  brand-mark: 0.55rem
```

Controls and buttons share a modest radius (`{rounded.control}` / `{rounded.button}`) so forms feel consistent. Status and priority chips use a pill (`{rounded.chip}`). Raised layers (sheet, popover) may use a slightly larger radius (`{rounded.raised}`) without becoming soft "bubble" UI.

Corners stay quiet. Radius is not a brand flourish; it only keeps touch targets and grouping readable.

## Components

```yaml
components:
  button-primary:
    backgroundColor: "var(--accent) (via servora-visual-tokens.ts)"
    textColor: "var(--paper)"
    rounded: 0.6rem
  form-control:
    height: 2.75rem
    rounded: 0.6rem
    padding: 0.72rem
  status-chip:
    rounded: 999px
  priority-chip:
    rounded: 999px
  card:
    rounded: 0.75rem
    border: "Soft Rule"
    shadow: "tokenized subtle card separation"
  emphasized-card:
    channels: "tone + border + icon/label + explicit text"
```

### Ant Design foundation

Ant Design (exact-pinned in `web/package.json`, currently `6.7.0`) is the runtime
library for reviewed complex primitives. `DESIGN.md` and `servora-visual-tokens.ts` remain
the source of truth for visual tokens, interaction rules, responsive structure, and
accessibility. Production modules outside `web/src/ui/antd/` must not import Ant Design
directly; feature screens consume Servora-owned adapters instead of raw primitives.

The application root pairs `ConfigProvider` with Ant Design `App`, uses the
`servora-ant` class prefix and Turkish locale, maps the canonical Servora tokens
through `servoraAntTheme`, and keeps popup layers at the document-body viewport
level. Feedback is obtained only through the owned `useAppFeedback` hook so it
inherits provider context. Optional Ant motion is disabled when
`prefers-reduced-motion: reduce` is active.

This foundation does not adopt Ant Design `Layout` or `Menu`, does not replace the Servora shell or navigation model, and does not authorize a mass migration to Ant `Form`. Ant `Card`, `Calendar`, `Statistic`, `Result`, `Progress`, `Popconfirm`, `Notification`, `Avatar`, `Badge`, `Segmented`, `Descriptions`, `Collapse`, `Drawer`, `Skeleton`, `Empty`, `Tooltip`, and related reviewed primitives are authorized through Servora-owned adapters when they improve comprehension, accessibility, or maintenance. Direct feature-level static message, notification, modal, or raw component imports remain prohibited.

P-05 prohibits raw Ant `Tabs` imports, including inside owned adapters.
The [import boundary](web/tests/antd-boundary.test.ts) checks named and subpath
imports. [Choose by intent](#p-05--view-selection-and-control-strips) for
routes, panels and filters.

### Ant component adoption policy

Ant Design is an implementation resource, not the visual source of truth. Feature modules express Servora domain concepts; adapters own Ant imports, semantic slot styling, theme mapping, responsive behavior, and accessibility fixes.

**Native-first preference (flexible guideline, not a blanket ban):** For new modules and new surfaces, prefer native HTML elements paired with canonical OPNEX tokens and owned primitives under `web/src/ui/` (such as `OperationalTable`, `ListSearch`, `FilterSheet`, `WheelDateTimeField`, `StatusChip`, `PriorityChip`, `PageHeader`, `PhoneInput`, `PasswordInput`) whenever they cover the interaction cleanly. This keeps bundle size small and gives direct control over mobile layout, keyboard focus, and 200% text reflow. Existing accepted Ant adapters remain supported and require no mass migration. When a new surface genuinely benefits from a complex reviewed Ant adapter (for example multi-column sorting, a calendar grid, or an existing dialog/feedback owner), reusing `web/src/ui/antd/<Adapter>` is permitted without extra bureaucracy—prefer keeping heavy adapters inside lazy-loaded routes.

**Direct adapter subpath imports (no barrel leakage):** Production modules under `web/src/` must import the exact adapter file (for example `../ui/antd/ResultState` or `../ui/antd/ServoraTable`) rather than the `ui/antd` barrel (`../ui/antd`). Barrel re-exports pull unrelated heavy adapters (`ServoraTable`, `ServoraCalendar`, `ServoraSelect`) into the initial entry preload graph; the [import boundary](web/tests/antd-boundary.test.ts) enforces direct subpath imports in production code.

**Reuse or extend existing adapters before adding new wrappers:**

```text
ResultState
EmptyState
LoadingSkeleton
RecordDescriptions
ResponsiveDrawer / ResponsiveFormDrawer
CompactConfirmationAction
ConfirmationAction
ReasonDialog
WorkflowSteps
ActivityTimeline
OperationalCard
MetricStatistic
ServoraCalendar
UserAvatar
IconSegmented
ContentCollapse / ContentAnchor
SettingsTabs
ServoraTable / StaffPerformanceTable
ServoraPagination / ServoraListPagination
ServoraSelect
useAppFeedback
```

Future Ant adapter families (such as `ServoraProgress`) require repository preflight to confirm genuine need before being added.

Do not wrap every Ant component merely to rename it. Create an adapter when Servora needs stable domain props, token/semantic styling, accessibility behavior, responsive behavior, or an import boundary.

### Basit seçimler ve tablo katmanları (UI-009, K-2 B ve K-3 A)

Basit evet/hayır seçimlerinde yerel HTML `input type="checkbox"` ve ortak
`.form-checkbox-row` stili kullanılır. Etiket kontrolle ilişkilendirilir.
Boşluk tuşu, görünür odak, devre dışı durum ve form gönderimi korunur.

Sıralama, genişletilebilir satır veya karmaşık kolon grubu yoksa `OperationalTable` kullanılır; varsa gerekçesi PR'da belirtilerek `ServoraTable` seçilir.
Personel performansında sıralama ve satır ayrıntılarını sunan mevcut
`StaffPerformanceTable` bu ikinci katmanın özelleşmiş adaptörüdür.
Grafik ve takvimler için erişilebilir HTML veri tabloları korunur.

Her iki katmanda da 390 px genişlikte ve %200 metin büyütmede (birlikte de)
sayfa düzeyinde yatay taşma olmamalıdır. Tablo kendi kapsayıcısında kaydırılır
veya mobil karta döner. Hücreleri ya da eylemleri kırparak gizlemek kabul edilmez.

### Card and operational emphasis

Ant Card semantic slots (`root`, `header`, `title`, `extra`, `body`, `actions`) may be styled through owned `classNames` and `styles`. These slot APIs improve styling control but do not automatically choose the correct outer HTML semantics. Independent records remain wrapped or rendered as appropriate `article`, `li`, `section`, or link structures with stable accessible names.

Recommended operational tones:

```text
default   → ordinary subject
new       → newly created/unread, with explicit "Yeni" text
upcoming  → approaching deadline, with remaining-time text
attention → action required or revision requested
overdue   → missed deadline, with explicit overdue text
success   → genuinely completed/approved result
selected  → current calendar/message/list selection
```

Color never acts alone. Every non-default tone needs a visible label, icon, status phrase, time phrase, or structural cue. Do not represent a continuously changing deadline only through a stale color class; derive the phrase from server-authoritative time or a bounded client clock strategy.

### Result

Use the existing `ResultState` adapter for 403, 404, 500, blocking error, success, warning, and completed-flow feedback. Full-page Result is appropriate when the current route cannot continue or an operation has reached a clear endpoint. Use a compact in-page Result when the surrounding record must remain visible. A completed JobCard may show a success result/banner with next actions, but it must not hide the authoritative completed record or timeline.

### Progress

Use Progress only for a real percentage, known step completion, or operation expected to take more than roughly two seconds. Do not invent percentages for indeterminate server work. Job lifecycle remains `Steps` unless the domain owns a real numeric completion value.

A notification `showProgress` bar represents the remaining auto-close duration of that notification; it is not task progress. Actual upload/import/export progress must be driven by measured operation data and rendered with `ServoraProgress` or an equivalent owned surface.

### Popconfirm and confirmation dialogs

Use `CompactConfirmationAction` / Popconfirm for short, low-complexity confirmations that need no additional input. Use `ReasonDialog` for a single command that needs a reason, and `ConfirmationAction` for a single command whose consequences, conflicts or irreversible/destructive effect must be confirmed. A decision among alternatives, with conditional fields or a broad consequence review, uses `ResponsiveFormDrawer` (see Decision forms under Screen principles). Never combine `window.confirm` or `window.prompt` with the Servora interaction system.

### Notifications

All message/notification APIs are obtained through `useAppFeedback`. Auto-closing informational notifications may use `showProgress` and `pauseOnHover`. Persistent errors, security notices, or actions requiring a decision must not disappear solely on a timeout. Notification copy and progress styling use canonical Servora tokens and privacy-safe payloads.

### Avatar and Badge

Use an owned Avatar with initials fallback. Image upload is limited to one profile photo per user under the storage and image-security requirements of `DECISIONS.md` PEOPLE-001 and [its contract](docs/features/staff-avatar.md). Badge may communicate unread count, verified/active state, or another real status. Presence dots and "online" claims are prohibited unless the product has an authoritative presence model.

### Segmented controls

Segmented controls are suitable for small mutually exclusive view or period choices such as `Ay / Ajanda`, `Bugün / 7 gün / 30 gün`, or icon-supported dashboard modes. Prefer icon + visible label. Icon-only items require an accessible name, tooltip where helpful, familiar meaning, and no ambiguity at 200% text zoom.

### Performance and bundle guardrails

Expanded Ant use is allowed under measured budgets:

- preserve route-level lazy loading,
- import reviewed components only inside owned adapter modules,
- keep the existing per-chunk bundle budget and report deltas in each visual PR,
- avoid rendering unbounded Card, Calendar, Timeline, Table, or message collections,
- use pagination, bounded summaries, or virtualization where scale requires it,
- avoid decorative animation and repeated timers,
- profile only when a real interaction or render regression is observed,
- do not reject a useful component based on generic "Ant is heavy" assumptions without bundle/runtime evidence.

### Button

Variants: **primary**, **secondary**, **destructive**, **ghost**. Sizes: **btn-sm** (alias: `compact-button`), **btn-md**. Both global compact declarations, including the destructive variant, use `var(--control-height)` as the minimum block height (44 CSS px at the default root size). The floor scales with the root text size. Preserve surface-specific clearance and existing scoped rules.
**Width is content by default.** Full width is explicit (`.btn-full`) or reserved for stacked form footers (login, people/task/delivery forms). Primary does not mean "span the row."
This slice keeps a **CSS class contract**; it does not introduce a separate React `Button` abstraction.

### Overlay dismiss control

Modal panel headers (Menü panel, notification center, form drawer, desktop command palette) dismiss through one shared icon-only control, `DrawerCloseButton` (`.drawer-close`): a fixed square `var(--control-height)` target (44 × 44 CSS px at default text size) with a 1rem stroke X glyph that is `aria-hidden`. The accessible name names the panel (`Menüyü kapat`, `Bildirimleri kapat`, `Formu kapat`, `Aramayı kapat`). The control never stretches to fill a grid column or flex track, never shows a visible `Kapat` text label in a modal panel header, and never uses a text glyph such as `✕` in place of the SVG. Backdrop dismiss, Escape and focus return stay owned by the panel. Inline, non-modal notices and dialog footers keep visible text actions (`Kapat`, `Vazgeç`).

### Surfaces

- **Section**: broad grouping that may rely on spacing and heading hierarchy.
- **Surface** (`.surface`): calm grouping for filters, detail summary, and low-emphasis panels.
- **Card**: one subject, summary, record, or action group through an owned Card adapter.
- **Emphasized Card**: operationally meaningful new/upcoming/attention/overdue/success/selected state using the Two-Channel Rule.
- **Surface-flat** (`.surface-flat`): lifecycle action bar or dense scanning region.
- **Raised** (`.surface-raised`): menus, popovers, drawers, mobile sheets, and sticky interactions.
Desktop list rows stay flat when list/table scanning is better; Card is not mandatory for every record.

### FormControl

Text inputs, selects, and textareas share `--border-control` / `--border-control-hover` / `--focus`, `--radius-control`, `--control-height`, padding (`0.72rem 0.85rem` for inputs/textareas; `0 0.85rem` for selects), hover/focus/disabled/error states, and optional hint (`aria-describedby`). Static short option lists (including filter toolbars, calendar assignee filter, report dropdowns, and duplicate resolution reason selects) use native `<select>` under this shared FormControl CSS contract; async or searchable large datasets use the owned `ServoraSelect` adapter.

### Date and time input (mobile wheel)

`WheelDateTimeField` (`web/src/ui/WheelDateTimeField.tsx`) is the shared date/time control for every application screen that collects a date, time, or date-time: job creation, calendar plans, sales, delivery, follow-up, assignment proposals, correction deadlines, filters, reports, settings and job detail. Each field keeps its previous id and, where the replaced input had one, its name, label, `required`/`disabled`, `aria-describedby`, and native value contract in every mode: `YYYY-MM-DDTHH:mm` (datetime), `YYYY-MM-DD` (date), `HH:mm` (time), or `''`. Desktop (`useNarrowShell()` false, the 64rem shell gate) renders the unchanged native `<input type="datetime-local|date|time">`, so a form swaps its input without changing state handling. Compact viewports (below the 64rem shell gate) render a field-styled 44px trigger that shows the value in Turkish (`Çar 26 Kas · 10:30`) or `Seçin`, and open a bottom sheet of 44px scroll-snap wheels: day (`Bugün`, `Yarın`, then weekday labels) / hour / minute for datetime, day / month / year for date, and hour / minute for time. `Tamam` commits through `onChange`; `Vazgeç`, the backdrop and Escape discard the draft. The committed value uses one `resolveSelection` rule for both the settled wheel path and a fast confirmation: wheel centers are flushed synchronously, the combination is kept when it is inside `min`/`max`, otherwise it moves to the nearest bound exactly. An off-grid bound minute is offered in its hour's minute wheel and keeps that hour selectable, so `09:43` or `09:58` can be chosen and confirmed. An empty value starts at now rounded up to the next `minuteStep` value inside its hour; `min`/`max` clamp the initial selection and disable out-of-range wheel entries. A time range may wrap midnight (`22:00–02:00`), and the day wheel renders the whole explicit `min`/`max` range so `Home`/`End` reach the real bounds. Optional fields expose `Temizle`, which commits `''`; required fields do not. On compact viewports a visually clipped native input with the same `type`/`value`/`min`/`max`/`required` (and the same `name` when the replaced input had one) keeps `FormData` and constraint validation identical to the input it replaces, and its `invalid` event shows the reason under the trigger (`En erken: …` / `En geç: …` for range errors, the mode's `… seçin.` message for a missing required value) with `aria-invalid` + `aria-describedby`; only the first invalid field in a submit takes focus. Each wheel is one focusable `spinbutton` (ArrowUp/ArrowDown, PageUp/PageDown, Home/End) and scrolling respects `prefers-reduced-motion`. The sheet owns its title + `Vazgeç`/`Tamam` footer and reuses the shared overlay focus-trap/restore helpers; it is neither a filter sheet nor a form drawer.

### P-06.5 — Live search

**Scope.** Every new module and every new or changed search experience uses
search as you type. This owner decision updates the Jobs pilot in P-06.2.
The default applies to future work even outside the original pilots. Record a
specific reason, equivalent feedback, owner decision and tests for an exception.

| User goal | Behavior | Implementation |
| --- | --- | --- |
| Narrow a list or board | Update results in place. Keep active filters, membership and sort. Reset pagination. | Labelled `ListSearch` with `useListQuery` for URL-driven reads, or `useLiveSearch` for a local draft. |
| Find a record to attach to a form | Show matching, authorized choices while typing. Require explicit selection. Keep the selected ID separate from search text. | Use searchable `ServoraSelect` or an existing domain selector such as `CustomerSearchSelect` or `ProductSelect`. Preserve multi-item quantities and paging. |
| Search a small local set | Filter immediately. Use Turkish locale rules for local text comparison. | Reuse the shared field or searchable selection adapter. Server matching stays with the owning API. |

- For remote list searches, debounce by `SEARCH_DEBOUNCE_MS` (300 ms after the
  last edit). Enter in the field flushes a pending search once. Clear without
  a typing delay, restore focus and cancel pending work. Treat composed input
  as a single edit. A submit shortcut may coexist with live results.
- In Jobs list and board, typing, flushing with Enter and clearing search
  replace the current history entry and reset pagination. Skip identical
  URLs. Explicit filter, page and view changes create Back destinations.
- Keep draft filters separate. Typing or pressing Enter in the search field
  must never commit an advanced filter draft. Gate late responses by query and
  viewer. Preserve the authorized scope, empty, loading, error and retry states.
- Use the shared `search` magnifier at the leading edge. In the compact Jobs
  bar its labelled adjacent button supplies the single magnifier. Use a visible
  label, a focusable `Aramayı temizle` action when populated, visible focus and
  minimum 44 × 44 targets. Preserve reduced motion and text/reflow behavior.
  Expose pending work and avoid moving focus when results arrive.
- For dropdown suggestions preserve arrow-key navigation, Enter to select and
  Escape to dismiss. Keep inline multi-product results keyboard reachable.
  Never auto-select the first match, submit the parent form or expand access.
- Test burst typing, Enter, clear, stale responses, filter and page retention,
  keyboard and compact layouts. The [source inventory](web/tests/live-search-boundary.test.ts)
  flags new raw search inputs. Verify behavior separately in the routed UI.
  [Implementation and evidence](docs/evidence/ui-009-p065/README.md).
- Use the same field for local staff and content filters, report search,
  messaging context pickers and sale contacts. Looking up a record must not
  attach it. Hiding an obsolete option starts with the first edit.
- The desktop command palette keeps its combobox semantics. Local pages and
  actions filter immediately. Remote customer and job lookups start at two
  characters and use the shared delay. Enter activates the highlighted entry.
  Label clear as “Temizle” beside the separate close icon.

### Filter Bars, Search & Pagination

- List and report toolbars wrap filters inside `.filter-region` and prefer `.surface-flat` (`var(--canvas)` + `--rule` border, no card-on-card shadow) with a desktop reset action (`Filtreleri temizle` / `Filtreleri sıfırla` / `Temizle`) whenever non-default filters are active. On viewports below `64rem`, high-density list filters collapse into `FilterSheet` while keeping primary search accessible. Where a submit shortcut exists, the compact toolbar renders it and the `FilterSheet` trigger as icon-only 44 × 44 controls (shared `search` / `filter` glyphs in `ui/signal-icons.tsx`) named `Ara` and `Filtreler` (or `Filtreler, N etkin`), with the active filter count also shown as a small badge; desktop keeps the worded `Ara` shortcut where present. P-06.5 governs when search runs. A selected quick-view membership (Onay kuyruğu, Düzeltme, Kapalı) and a report grouping are view choices, not filters, so they never show the reset action. Report date presets highlight from the URL range, so a reload or the default range keeps the right preset pressed.
- Fixed-page offset lists standardize on `ServoraListPagination` (`Sayfa X / Y · Toplam N <öğe>`), hiding automatically on single-page results (reports whose count is part of the answer keep `Toplam N <öğe>` via `showSinglePageTotal`) and preserving keyboard focus across page transitions. Cursor-based continuation streams (duplicate pair scan, job notes, older messages, notifications, append-mode staff lateness) intentionally keep explicit cursor buttons rather than total-page counters.
- Expandable table rows use an icon-only chevron toggle (44px, `aria-expanded`, record-specific accessible name and a tooltip) instead of a repeated word in every row; mobile cards keep a worded `Ayrıntıları göster` disclosure.

### Status and priority chips

Both are required for operational scanning. Soft fill + visible Turkish label (and optional non-color shape). Color never alone. No left side-stripe accents on cards or chips.

The shape channel is the shared inline SVG set in `web/src/ui/signal-icons.tsx` (status, priority, job type, lifecycle command, and signal glyphs). Glyphs are `aria-hidden` and never replace the visible label; no icon library is introduced. Status tones: `Atandı` neutral, `Kabul edildi` Information Blue, `Uygulanıyor` accent, `Yönetici kontrolünde` and `Düzeltme istendi` Delay Amber (attention, never Critical Red), `Tamamlandı` Confirmed Green, `İptal edildi` Critical Red, `Geçersiz` muted. Lateness signals use Delay Amber with explicit time text. The `Takip` badge marks follow-up continuity (a card created from another card's follow-up), not the `Takip görüşmesi` meeting kind, which is already the type label. Activity timeline markers use the same five tones (success, info, warning, danger, neutral); an advisory location difference is shown once, as a Delay Amber badge.

### New job control

One primary create control per viewport. Desktop (≥1024px): the top bar owns it. By default it is the global **Yeni iş** disclosure menu, without focus trap; Escape returns focus. A page whose own primary job is creating a different record registers that create action (`web/src/shell/page-create-action.tsx`) and the top bar shows it in place of **Yeni iş**: Ürünler → **Yeni ürün** (only for roles that may manage the catalog), Müşteriler → **Yeni müşteri**, Takvim → **Yeni plan**. The page decides the label, permission and disabled state; when it registers nothing the top bar falls back to **Yeni iş**. Jobs and every other route keep **Yeni iş**. On desktop, page headers do not render a second create control (the page's own button carries `.page-create-action` and is hidden at ≥1024px); below 1024px those page buttons stay, because the mobile top bar has no create control. Create options come from one ordered source (`web/src/jobs/new-job-options.ts`) shared by the create menu and the command palette quick actions. Mobile/tablet (`<1024px`): the single create entry is the centered bottom-navigation action, which opens the existing bottom sheet with focus containment while it is modal; it is available on every mobile route for the roles that could already create jobs. The former jobs-list sticky create bar is removed. Routes remain the existing create flows.

### Mobile top bar

A **single** sticky top bar: resolved route title from the single route-identity source and the notification affordance. In normal layout, the top bar MUST NOT contain a menu trigger (the single Menü entry is the bottom-navigation control); under the user-approved UI-004 short-viewport exception, only when critically short mobile geometry switches both bars in flow (`barsInFlow`), the single Menü trigger moves into the mobile top bar (`drawerAction`) while remaining absent from the bottom bar so only one Menü trigger exists. The top bar MUST NOT contain brand chrome below 1024px, MUST NOT contain breadcrumb or return logic (return renders through the PageHeader region), and MUST NOT repeat the route title as a second visible copy in content. The notification target size MUST NOT be reduced to recover title space. Common static section names MUST remain readable at supported widths (named regression: at 320px `Genel Bakış` MUST NOT degrade to a meaningless clip); long dynamic entity names MAY ellipsize. Readability is judged by rendered geometry, never by character counts.

### Route identity and navigation registries

Navigation and route identity are coordinated but separate systems. The navigation model owns destinations, role/capability filtering, bottom-navigation and menu-panel placement, and landing/home policy. The route identity registry owns static route identity, the generic fallback title, deterministic hierarchy, param-aware parent location, and breadcrumb semantics. Authorization and home policy MUST NOT be duplicated into route identity.

Every distinct static route with a different canonical title, hierarchy position, or document-title identity MUST have its own route identity key. Umbrella ids covering multiple differently titled static routes are prohibited. Dynamic instances sharing one semantic pattern share one id and use a runtime label overlay.

A route identity entry owns `id`, `title` (generic fallback), `parentId`, optional `parentLocation(params)`, and optional authenticated-shell `section`. Parent URLs MUST reuse the canonical builders from `paths.ts`; URL templates MUST NOT be duplicated. Shell-external routes (login, forbidden, not-found) MUST NOT carry a fake navigation section. Route metadata MUST NOT contain primary/secondary actions, tabs, filters, authorization, loading/business state, home eligibility, or mobile-specific title aliases.

### Resolved active identity

There is exactly ONE resolved active route identity. It combines static route identity, current params, and an optional plain runtime label supplied by the page after domain data loads into one resolved value. The identity layer MUST NOT fetch domain data and MUST NOT import domain entity types.

PageHeader H1, MobileTopBar title, breadcrumb current item, and `document.title` MUST all consume this same resolved value. No surface MUST independently reconstruct a title fallback.

### PageHeader

PageHeader owns identity presentation: optional section/eyebrow, the semantic H1, optional description, the desktop breadcrumb region, the return-context region, and a page-owned actions passthrough region. Tabs and filters remain page composition below the header. Actions arrive as rendered page-owned controls, never as serialized route metadata. PageHeader MUST NOT own authorization decisions, business actions, pending/loading business logic, tabs, filters, or page data fetching.

### Route identity by viewport

**Desktop (≥1024px).** PageHeader renders the visible semantic H1; nested routes render the hierarchy breadcrumb above it. The desktop top bar MUST NOT repeat the route title and MUST NOT contain a second brand; it remains global shell actions/chrome.

**Mobile/tablet (<1024px).** MobileTopBar renders the visible route title; PageHeader retains the semantic H1 visually hidden. There MUST NOT be a second visible copy of the route title in content.

### Breadcrumb

Desktop breadcrumb is hierarchy-derived, param-aware, never browser history, and never entry context. It appears on nested routes where hierarchy adds information (for example `İşler / <iş>`, `Raporlar / Personel`, `Ayarlar / Güvenlik`, `Müşteriler / <müşteri> / <ilgili kişi>`). Root/list routes MUST NOT render decorative breadcrumbs. A Calendar entry into a job MUST NOT insert Calendar into the breadcrumb; the crumb stays `İşler / <iş>`.

### Return model

Three distinct concepts MUST NOT be conflated. **Hierarchy parent** is deterministic and registry-derived; it drives the breadcrumb and provides the fallback for nested routes. **Context return** is optional and entry-context-derived (for example Calendar → Job). **Return target** is the valid context return when available, otherwise the hierarchy parent.

### Mobile ReturnLink

Nested routes on mobile/tablet expose one ReturnLink, `‹ {label}`, through the PageHeader return-context region: Calendar → Job shows `‹ Takvim`; a direct job URL shows `‹ İşler`; Settings Security shows `‹ Ayarlar`. Root routes have no ReturnLink. The legacy mixture (`Geri`, `İşlere dön`, `Listeye dön`, `Müşterilere dön`, and similar hierarchy-return labels) is not part of this design. Flow-local controls such as compose-close/cancel remain separate.

### Desktop context return

Desktop breadcrumb remains hierarchy-only. PageHeader MAY additionally show a compact contextual-return control ONLY when a valid context return exists AND differs meaningfully from the deterministic hierarchy parent. Calendar → Job Detail shows breadcrumb `İşler / <iş>` plus `Takvime dön`. Jobs → Job Detail shows the breadcrumb with no redundant return control. Direct URL shows the breadcrumb with no context control.

### Context-return safety

Context return is optional, ephemeral, non-portable, and untrusted input; a deterministic hierarchy fallback is always required. A valid context return MUST resolve to a known internal route, contain no external scheme/host, satisfy current-user route access, preserve safe internal query/search, preserve hash only where useful, and fail closed to the hierarchy fallback. `history.back()` MUST NOT serve as the application return contract. Open-redirect-shaped raw URL mechanisms are prohibited.

### Document title

The unified rule is `{resolved route title} · Dünya Dental`, applied consistently in browser mode and standalone PWA mode with no fork. While entity data is unavailable the generic fallback applies (for example `İş detayı · Dünya Dental`); after the runtime label resolves, `{entity label} · Dünya Dental` applies. `CANONICAL_DOCUMENT_TITLE` remains boot/fallback behavior only.

### Brand

Approved brand variants are `full` and `login-hero`. A compact variant is future work and MUST NOT be required. The brand component owns the canonical variant-to-asset mapping, accessible branding semantics, the rendered sizing contract, and linked/non-linked rendering based on the supplied target. It MUST NOT inspect user role, choose role-aware landing, or import authorization/navigation policy; shell/navigation policy resolves home and passes `to`.

Placement is normative. Desktop (≥1024px): sidebar shows the full brand; the top bar shows no brand. Mobile/tablet (<1024px): the top bar shows no brand and the mobile menu carries no brand block. Login shows the login hero brand. At most one prominent shell brand is visible in the active shell context. Small-screen title pressure MUST NOT be solved by resizing the wordmark.

### Home

Role-aware home remains navigation policy: overview when eligible/enabled, otherwise jobs, per existing product rules. Home eligibility MUST NOT be added to route identity. AppShell/navigation resolves the home destination and passes it to the brand component; the brand stays presentational.

### Shell responsibility matrix

- **Navigation model:** destinations, role/capability filtering, bottom-navigation and menu-panel placement, landing/home policy. MUST NOT own identity facts or title strings.
- **Route identity registry:** static identity, generic titles, deterministic param-aware hierarchy, breadcrumb semantics. MUST NOT own authorization, home policy, fetching, or domain types.
- **Resolved-identity layer:** the single combination of static identity, params, and runtime label. MUST NOT fetch or render.
- **AppShell:** viewport switch, drawer with focus trap/restore, topbar/bottom-nav/content composition, document-title wiring from the resolved identity, home-target resolution passed to Brand. MUST NOT recompute titles or return targets.
- **Desktop top bar:** global quick search (`⌘K` / `Ctrl K`, lazy-loaded command palette over pages, customers and job cards through existing role-scoped endpoints), the single desktop create control (**Yeni iş**, or the current page's registered create action), notifications, and the account menu (a disclosure with profile, security and settings links and `Oturumu kapat`). Search yields width before the account name truncates. MUST NOT render the route title or a brand. The desktop sidebar footer carries only copyright and build identity.
- **PageHeader:** H1, eyebrow, description, breadcrumb region, return-context region, actions passthrough. MUST NOT own authorization, business actions, tabs, filters, or data fetching.
- **MobileTopBar:** resolved route title, notification affordance; owns the single `Menü` trigger only under the user-approved UI-004 short-viewport in-flow exception (`barsInFlow`), never duplicated in the bottom navigation. Outside that exception MUST NOT own a menu trigger, breadcrumb, hierarchy, return logic, or brand.
- **Brand component:** variant-to-asset mapping, accessible semantics, sizing contract, linked/non-linked rendering from supplied target. MUST NOT own role, home, or authorization policy.
- **Page/route:** business content, actions with pending states, tabs, filters, entity loading, plain-string runtime label supply, flow-local back. MUST NOT hand-roll hierarchy chrome, bespoke hierarchy back buttons, document-title strings, or per-surface title fallbacks.

No layer SHOULD recompute another layer's identity or policy facts.

### Preserved shell systems

This contract integrates with, and MUST NOT replace: role-aware navigation filtering, the navigation destination source of truth, drawer focus trap and restore, `aria-current`, bottom-navigation and single-menu-panel behavior, forms and destructive confirmations, the Slice 2 focus contract, Slice 1 responsive chart systems, and the 64rem shell breakpoint.

### Mobile scroll clearance

Below the 64rem shell breakpoint, AppShell keeps keyboard focus scrolling, `scrollIntoView` and focus moved to an in-page target clear of the sticky mobile top bar and the fixed bottom navigation; at enlarged text (root font above `16.5px`) the bottom navigation contracts to a 3/4-slot fit without label wrapping or targets below `44 × 44` CSS px, and when critically short viewport geometry places both bars in document flow (`barsInFlow`, UI-004) they contribute zero fixed clearance (`--shell-mobile-top-height` and `--shell-mobile-bottom-height` resolve to `0px`). It does this once, at the document level: `html:has(.authenticated-shell--mobile)` sets `scroll-padding-top: calc(4.5em + env(safe-area-inset-top, 0px))` and `scroll-padding-bottom: calc(6.5em + env(safe-area-inset-bottom, 0px))` (UI-009 P-01 Option A). At the root, `em` follows the computed font size in WebKit when CSS enlarges text. Pages MUST NOT repeat this clearance. A surface with its own sticky or fixed region (for example the weekly report editor action bar) MAY declare a more specific clearance for that region. The earlier per-surface rules with the same values (F31, R22.1, Final B) stay until a separately approved cleanup. Scrolling inside drawers and dialogs is their own container's and is not covered by this rule. Desktop renders no mobile shell and is unaffected.

### Mobile shell geometry contract

While `.authenticated-shell--mobile` is mounted below the 64rem shell breakpoint, AppShell measures the rendered border-box heights of `.mobile-top-bar` and `.mobile-bottom-nav` via a single `ResizeObserver` and publishes `--shell-mobile-top-height` and `--shell-mobile-bottom-height` (pixel values) on `document.documentElement` (`:root`), where document-level `scroll-padding` and mobile surfaces can read them. Both measured heights already include `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` from the bars' own padding/min-height; consumers MUST NOT add safe-area a second time when reading these variables (safe-area belongs only inside the fallback expression used before measurement). AppShell disconnects the observer and removes both custom properties when switching to desktop, unmounting, or changing user session. Other screens keep Option A's existing scroll-padding values; sticky surfaces (starting with F32's weekly report editor action bar) consume these shared properties instead of hardcoding bar height guesses.

The weekly editor selects mobile placement from AppShell's rendered layout. Its geometry policy uses the computed font size for padding and snapshot invalidation. The CSS root font can change without changing the browser's media query breakpoint. The editor publishes `--weekly-editor-actions-height` only while the action bar is rendered sticky, and clears it on static layout, desktop, or removal of the editor. On this mobile route, document scroll padding reserves the measured shell chrome. Editor controls outside the action bar reserve the measured sticky height as a scroll margin. If native focus scrolling still leaves a textarea under the shell or bar, only the focused textarea receives a geometry-based scroll correction. Native focus order is preserved.

### Bottom navigation and Menü

Destinations come from one navigation model shared with sidebar and menu panel. In normal layout, the single mobile **Menü** control exists in the bottom navigation and the mobile top bar has none. Under the user-approved UI-004 short-viewport exception, only when critically short geometry places both mobile bars in flow (`barsInFlow`), that single **Menü** trigger moves into the mobile top bar and is omitted from the bottom navigation (never duplicated in both bars). The panel opens from the right edge and shows the account row (name, role, `Oturumu kapat`) first, then destinations in two groups: `Çalışma` (operational destinations) and `Hesap ve destek` (settings, documentation, help, backup). It carries no brand block. Closing restores focus to the active Menü trigger, and removing a focused bottom-navigation link or switching a focused Menü trigger transfers focus to the surviving Menü opener.

At default text size, the bottom navigation holds at most five slots unchanged. Under enlarged text (`> 16.5px` root font), when five slots cannot fit without truncating labels or shrinking targets below `44 × 44` CSS px, it steps down to **4** slots (top two direct destinations, `Yeni iş`, and `Menü` when bottom-mounted) or **3** slots (`İşler`, `Yeni iş`, and `Menü` when bottom-mounted); dropped destinations remain reachable in the `Menü` panel. Every destination shows an `aria-hidden` inline SVG icon above an always-visible text label, interaction targets stay at least 44 × 44 CSS px, and one centered `Yeni iş` action opens the create sheet for the roles that could already create jobs.

### Job lifecycle guidance (detail-first)

These surfaces use existing design tokens, surface levels, button variants, and chip rules.
They do not introduce a second visual system. Reviewed lifecycle adapters may
use the owned Ant Design boundary in later implementation PRs.

- **Lifecycle stepper** (`.servora-workflow-steps` via `WorkflowSteps`): screen-reader
  ordered list plus visual Ant Steps of presentation phases
  (`Atandı` → `Kabul edildi` → `Uygulanıyor` → `Yönetici kontrolü` → `Tamamlandı`).
  Current step uses `aria-current="step"`. Complete, current, skipped (`Atlandı`),
  attention (revision loop), and upcoming states use text/icon semantics plus restrained
  color—never color alone. Attention is Delay Amber with explicit text; it is never
  Critical Red and never Ant's `error` status. Desktop: five-column when space permits;
  fall back to compact vertical without horizontal page scroll. Mobile: a one-line
  compact summary (`3 / 5 · Uygulanıyor`) that expands into the full vertical stepper
  through a native disclosure (UI-005).
- **Mobile job detail order** (UI-005, below 1024px, owner decision 2026-11-25): title and
  status chips → compact lifecycle strip → responsibility panel with its primary command(s) →
  requirements, record details, notes and history. The strip is the job card's signature
  header: one row of five phase markers joined by a line plus `3 / 5 · Uygulanıyor`, expanding
  into the full vertical stepper; an attention phase reads `Dikkat gerekiyor` in Delay Amber. Manager-only lateness history is a
  collapsed disclosure below the workflow; the open lateness signal keeps its place.
  Desktop keeps the stepper above the record and the decision group in the work rail.
- **Early-start authorization**: lives with the schedule it describes (after the schedule edit
  form, or after the record facts). Idle is one row, `İzin verilmedi` plus a secondary
  `Erken başlamaya izin ver` disclosure that reveals the help text and the confirm action; a
  granted authorization is a single status line. The offer is hidden when the job has no
  planned start or its planned start is not in the future.
- **Responsibility panel**: calm Surface grouping that states who should act next and what
  consequence follows the primary command. Management intervention outside review stays
  secondary even when allowed.
- **Requirements checklist**: backend requirement codes mapped to Turkish labels; met /
  missing / invalid states remain scannable for Staff during execution and correction.
- **Approval review panel**: Manager/Admin summary of submission facts and readiness before
  decision controls. Primary decision is **Kontrolü tamamla ve işi kapat** (confirmation
  required); secondary is **Düzeltme için personele geri gönder** with mandatory reason.
- **Management guidance panels**: Job Detail groups recovery-state assignment offers
  and open Staff change requests into one `Müdahale gereken durum` region
  (`ManagerRecoverySection`) with a single **Görevi çözüme ulaştır** action for
  `MANAGER`/`ADMIN` (no duplicate sibling recovery CTAs). It opens the owned
  `ResponsiveFormDrawer` (`Görevi çözüme ulaştır`) as one single-decision form:
  case context (`İş ve durum özeti` with distinct source facts when offer and
  request coexist), a native radio group inside `<fieldset><legend>Kararınız</legend>`
  ordered by JOB-013 suggestion/reason (with `Önerilen` and `Personel önerisi`
  tags and no pre-selected destructive `CANCEL`), conditional inputs only for the
  selected decision, an authoritative `İşlem sonucu` preview (`Değişmeyenler`,
  offer outcome, request disposition), and one explicit footer submit alongside
  `Vazgeç`. Neutral acknowledgement (`ACKNOWLEDGED_ONLY`) and rejection
  (`REJECTED`) receipts use separated non-green informational feedback
  (`detail-feedback-info` + `timeline-info` icon) rather than Confirmed Green.
- **Workflow dialogs**: confirmation for completion and withdraw-to-edit; reason capture for
  revision and cancel. Contain focus, support Escape when safe, restore focus to the opener,
  disable controls while pending, announce status/errors via live regions.
- **Terminal banner**: cancellation (`CANCELLED` / `İptal edildi`) and historical
  invalidation (`INVALIDATED` / `Geçersiz`) are not green completions. Banner shows actor,
  time, reason, and frozen source phase (plus restoration cue where applicable); completed
  state (`COMPLETED` / `Tamamlandı`) uses Confirmed Green only for true success.
- **Planning & scheduling surfaces**: every date and time control is the shared
  `WheelDateTimeField` (native input on desktop, wheel sheet on compact). Job detail
  presents the planned time as one compact summary row (the owning label plus
  `Per 26 Kas · 13:00–13:30 (30 dk)`) with a secondary 44px `Değiştir` action; the
  editor opens only on request, from the change-request/assignment "new time"
  guidance (with focus), or from the past-start "shift forward" path. Editing keeps
  the wheel field, one horizontally scrolling scroll-snap row of quick presets with
  a right-edge overflow affordance, planned interval/duration preview, and running
  Sunday/past-start `status` hints. `Personel için uygun saatler` becomes a compact
  horizontal day strip: a `Per 26 Kas` label followed by 44px start-time chips
  whose accessible name carries the full interval (`26 Kasım Perşembe 10:00–10:30`);
  `Daha fazla göster` is a compact text button at the end of the strip. Selecting a
  chip commits the same value as the slot list did. The reason textarea
  (`Tarih değişikliği gerekçesi`, `rows=2` with the 500-character hint) appears only
  once the value differs from the saved one and the job carries open lateness (or
  the server demands it on submit). The action row is primary
  `Planlanan zamanı kaydet` plus secondary `Vazgeç`, which restores the saved value
  and collapses the editor. Desktop keeps the same structure; preset and slot
  strips may wrap instead of scrolling there. Unacknowledged past-start submissions
  recover in-flow through `PastStartAcknowledgementDrawer` with an optional shortcut
  to shift forward to the next open working slot. Calendar unifies manual plans
  under **Kişisel plan** (concise `Plan` chip in desktop month cells to prevent
  1024px clipping; `Yeni plan` in the desktop top bar via `page-create-action.tsx`).
- **Compact workflow summary** (list/board): ordinal phase string such as
  `3 / 5 · Uygulanıyor` with optional attention flag. Secondary to the technical status
  chip; never replaces board column status labels.
- **Jobs list control surface** (below 1024px): search stays visible; filters and the
  Liste/Pano view switch live in the existing filter sheet so the first record is
  reachable in the first screen. The status quick-view strip never clips without a
  visible overflow affordance (UI-005).
- **Accessibility / responsive**: ≥ 44×44 CSS px targets, visible focus, 200% text and 400%
  reflow without clipped meaning or horizontal task scroll, `prefers-reduced-motion`
  disables optional workflow motion, one primary action per responsibility region on mobile.

## Module styles

Keep new feature styles in the owning module's stylesheet and scope selectors
to its component or region. Do not add global selectors to `web/src/styles.css`
for a new module. Reuse existing tokens and shared components. Verify the
affected route and a neighboring consumer when modifying a shared rule.

## Visual review evidence

Follow [the rendered UI evidence workflow](docs/ui/visual-review-workflow.md)
under DECISIONS.md UI-003 for design and visual implementation. Its default is
Playwright + headless Chromium rendering real React components with consistent
synthetic data. Use the existing design tokens and owned Ant adapters in those
captures. UI-001 and PRODUCT.md continue to own accessibility completion.

## Do's and Don'ts

### Do:

- **Do** design mobile workflows around one-hand action and desktop workflows around operational scanning.
- **Do** use familiar navigation, form, list, table, menu, and disclosure patterns.
- **Do** show JobCard status, customer, assignee, date, priority, delivery purpose, and quantity with a controlled hierarchy.
- **Do** provide immediate press feedback and short state transitions without delaying the action.
- **Do** use explicit accessible lifecycle commands; the current board is read-only and does not implement drag or swipe transitions.
- **Do** design default, hover, focus, active, disabled, loading, error, empty, forbidden, retry, and stale-version states.
- **Do** keep focus visible and interaction targets at least 44 by 44 CSS px where applicable.
- **Do** support `prefers-reduced-motion`; later translucent surfaces must also support reduced-transparency and increased-contrast preferences where the platform exposes them.
- **Do** validate typography, contrast, zoom, reflow, keyboard order, touch behavior, and screen-reader semantics in real workflows.

### Don't:

- **Don't** create small-font, table-heavy, exhausting ERP screens.
- **Don't** make every Kanban card a different color or imitate a toy-like Trello board.
- **Don't** produce cold, old, form-only sterile hospital software.
- **Don't** copy Notion's whitespace or freedom in a way that obscures required commercial data.
- **Don't** imitate Apple with oversized whitespace, excessive animation, heavy blur, decorative glass, sound, or haptics.
- **Don't** use dark navy, gray, and small type to manufacture a formal bank-software identity.
- **Don't** add distracting badges, saturated color, or notification pressure from social-media patterns.
- **Don't** shrink desktop Kanban into a crowded mobile viewport.
- **Don't** use generic healthcare white and bright turquoise as an automatic category theme.
- **Don't** copy generic SaaS card grids without role-specific information hierarchy; do not use decorative gradient text, meaningless side stripes, fake hero metrics, or nested containers. Purposeful dashboard grids and operational Card variants are allowed.
- **Don't** use bounce, elastic easing, confetti, particles, parallax, staggered list entrances, or page-load choreography.
- **Don't** let momentum, drag distance, or animation bypass backend JobCard transition rules.
- **Don't** use color as the only carrier of status, priority, lateness, warning, success, or error.
- **Don't** reach for a modal before inline disclosure, a dedicated page, or a non-blocking panel has been considered.


## Historical Direction Pointer (Phase U — 2026-07-26)

The July 2026 Phase U visual direction amendment (overview/analytics/calendar/messaging integration against Ant primitives) has been shipped and incorporated into the sections above. Archival rationale and resolved plans live in `docs/superpowers/specs/2026-07-26-servora-ant-visual-language.md`, `docs/superpowers/plans/2026-07-26-phase-u2-calendar-visual-closeout.md`, and `docs/superpowers/plans/2026-07-26-phase-u-workspace-visual-composition.md`.
