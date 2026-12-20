# OPNEX UI pattern catalog — design language plus design engineering

- Date: 2026-12-03
- Status: **PLAN WITH OWNER DECISIONS (2026-12-03; delivery restructured 2026-12-06)** — S0–S2 are done (UI-008 #597; the UI-009 catalog decision, its DESIGN.md cards and the AGENTS.md procedure in UI-STANDARD-001 revision 4), S3-A is done (#608) and S3-B is closed at its S3-B2 scope (#612). Delivery moved from whole-app stages to per-pattern packets on 2026-12-06; see §12.
- Scope: plan and proposed structure only; documentation only.
- Inspected main: `733f80e46698df26b76b770aa01cb4a15e7c9044`. Source measurements below were taken on that tree and are counts, not defect claims.
- Implementation, binding document changes, CI changes, merge and production: **HOLD**. This plan is not an accepted UI decision, a new authority source or implementation permission.

## 1. Goal

For a dated program-level history, current packet status and all 14 families, see the [UI/UX standardization roadmap](2026-12-12-ui-009-standardization-roadmap.md). This original plan and its owner amendments retain their authority boundaries.

OPNEX already has a design language: UI-001 direction, DESIGN.md tokens and components, UI-007 screen principles and accepted feature contracts. What it lacks is a way to turn that language into **repeatable answers** for the recurring building blocks of a screen. Without that, every new module or capability re-decides how to group buttons, lay out a form footer, show an empty state or switch views, and the owner has to correct the same kind of mistake again (RESCUE-006/B was the latest example).

Outcome: an agent or contributor starting from a fresh checkout picks an **accepted pattern** for each region of a screen instead of inventing a layout. A missing pattern is proposed and approved once, then reused everywhere. The standard is backed by owned components and executable checks, not only by reading.

Non-goals: no fixed page template (UI-007 keeps screen composition per screen type and domain), no redesign of accepted screens, no mass migration, no new UI framework or component library, no Storybook-style dependency.

## 2. Four layers

| Layer | Owner | State today |
| --- | --- | --- |
| 1. Design language | DESIGN.md, `web/src/ui/servora-visual-tokens.ts`, `web/src/styles.css`, UI-001, UI-007 | Exists and accepted. |
| 2. Pattern catalog | DESIGN.md (proposed new section, §4) | **Missing.** Rules exist for some patterns but are scattered across DESIGN.md sections, decisions and feature gates. |
| 3. Owned components | `web/src/ui/`, `web/src/ui/antd/` | Partly exists (see §5). Some recurring patterns have no owner. |
| 4. Guards | `web/tests/*-contract.test.*`, `web/scripts/*-geometry.mjs`, CI | Partly exists. No pattern-level rendered reference; the RESCUE-006/B gain has no always-on guard (see the UI-STANDARD-001 review). |

Skills support the layers; they do not replace them. Order of authority stays UI-001: product documents and accepted decisions → WCAG 2.2 AA and user safety → DESIGN.md (including the catalog) → `impeccable` (UI-008, [#597](https://github.com/emrahozcelik/servora-med/pull/597)) → selective Apple interaction reference. `modern-web-guidance` is a platform/implementation reference for current web APIs (dialog, popover, container queries, forms); by owner decision it is recommended when the host provides it, not required and not vendored (§8).

## 3. Design engineering principles

1. **One source per concern.** Tokens own values, owned components own behavior and accessibility, catalog cards own when and how a pattern is used, screens own composition. A feature does not restyle a pattern that has an owner.
2. **Composition over configuration.** Patterns compose existing owned components. A small owned layout primitive is allowed only when a pattern cannot be expressed with existing components and CSS contracts, and only with explicit authorization (AGENTS.md §1, §10). Button stays a CSS class contract (DESIGN.md Button).
3. **Verify behavior once, at the owner.** Pattern behavior (states, keyboard, overflow, reflow) is tested at component/pattern level against a rendered fixture; a consumer verifies integration only.
4. **Executable guards over attested reading.** Contract tests, geometry runners and a scoped ratchet catch regressions. A PR checklist is navigation for the reviewer, not proof.
5. **Change through decisions.** A new pattern or a variation is proposed, approved by the owner and recorded in DESIGN.md (and DECISIONS.md where policy changes). An owner correction is classified as existing-rule compliance, a proposed general rule or a feature exception (UI-STANDARD-001 D10).
6. **Incremental adoption.** Accepted screens and their evidence are preserved. Existing divergence is audited and migrated slice by slice; it is not treated as a blanket defect.
7. **Signature patterns are protected.** A pattern the owner names as an OPNEX signature (currently P-14, the Operational Workflow Stepper) keeps its accepted form, semantics and placement. A catalog card codifies it; it does not reinterpret it. Changing or extending it needs an explicit owner decision.

## 4. Pattern card format

Each catalog entry is one short card in DESIGN.md. Repeat nothing that an existing section already owns; link it.

| Field | Content |
| --- | --- |
| ID / name / status | `P-NN`, name, PROPOSED or ACCEPTED (decision link). |
| Intent | The user task it serves; when **not** to use it and the alternative pattern. |
| Anatomy | Regions and their order on mobile (< 64rem) and desktop. |
| Owned implementation | Component(s), CSS contract, tokens. |
| Behavior and accessibility | States (default, hover, focus, active, disabled, loading, error), semantics, keyboard, focus return, 44 × 44 targets, 200% text, reflow, reduced motion. |
| Content | Label length and tone for Turkish UI text, counts, empty and error copy. |
| Do / Don't | Concrete anti-patterns seen in this codebase. |
| Reference | Accepted screens that already implement it. |
| Evidence and guards | Pattern fixture entry, contract test, geometry check. |
| Exceptions | Registered, owner-approved exceptions with scope. |

## 5. Pattern families and waves

Counts were measured on `733f80e` with `grep` over `web/src`. They show where decisions are missing, not confirmed violations.

| ID | Family | Existing owners and rules | Observed divergence / gap | Wave |
| --- | --- | --- | --- | --- |
| P-01 | **Action groups and command placement** (header, section, form footer, row, toolbar; primary/secondary/destructive order; max visible actions and overflow menu; mobile stacking) | DESIGN.md Button (variants, content width), UI-007 one primary per group, UI-004/UI-005 placement rules | DESIGN.md Button section is four lines and has no group rules. 32 distinct `*-actions/*-buttons/*-footer/*-toolbar` selectors in `styles.css`; 24 distinct `*-actions` class names in TSX. No owned group contract. | 1 |
| P-02 | **Form anatomy** (field order, labels, hints, validation, required marking, footer, page form vs drawer form, pending/conflict/receipt) | DESIGN.md FormControl, WheelDateTimeField, UI-007 decision surfaces, `ResponsiveFormDrawer`, Connected Workflows gate | Field and footer layout is decided per form; 53 inline `form-error role="alert"` sites follow a convention that has no catalog card. | 1 |
| P-03 | **Page header, return and context** | DESIGN.md PageHeader, return model, UI-004, `PageHeader` (35 consumers) | Mostly accepted; ReportShell's `PageHeader.actions` navigation is recorded drift for owner disposition (UI-STANDARD-001 I-20). | 1 (codify) |
| P-05 | **View selection and control strips** (panel tabs, route navigation, quick filters, segmented choices) | [UI-STANDARD-001 revision 3](2026-12-03-ui-standard-001.md): D01–D10, semantic matrix, E0 guard design; reviewed `ACCEPTABLE` | Five strip implementations; `role="tab"` on filters in three places. Detailed input already reviewed. | 1 |
| P-04 | **Lists, rows, cards and row actions** (incl. selection and bulk actions) | UI-007 list vs queue, `OperationalCard` (16), `OperationalTable`, `ServoraTable`, `ServoraPagination` (15) | Row anatomy and row-action placement are decided per screen. | 2 |
| P-06 | **Search and filters** | DESIGN.md Filter Bars, `FilterSheet`, native `<select>` under the FormControl contract (accepted) | Filter bar layout per screen; reset/applied-count rules exist but are not a card. | 2 |
| P-07 | **State surfaces** (loading, true empty, error, stale, forbidden, not loaded vs zero) | `EmptyState` (25), `ResultState` (33), `LoadingSkeleton` (21), UI-007 dashboard states | Some hand-rolled loading/empty text remains (e.g. 6 `<p aria-busy>` in 3 files). | 2 |
| P-08 | **Feedback and confirmation** (inline, toast, banner; confirm, reason, consequence) | `useAppFeedback`, `CompactConfirmationAction`, `ConfirmationAction`, `ReasonDialog`, UI-007 decision surfaces | Choice rules exist in UI-007; inline success/error placement is not a card. | 2 |
| P-09 | **Detail sections and progressive disclosure** | UI-007 detail rules, UI-005 (JobCard only), `ContentCollapse`, `RecordDescriptions` | Section order and disclosure per record type. | 3 |
| P-10 | **Dashboard and metrics** | UI-007 dashboard rules, `MetricStatistic` | Card layout and drill-in per dashboard. | 3 |
| P-11 | **Status, priority and badges** | `StatusChip`, `PriorityChip`, DESIGN.md chips, Two-Channel Rule | Mostly accepted; codify. | 3 |
| P-12 | **Inputs beyond text** (date/time, selection, slot pickers, phone) | `WheelDateTimeField` (25), `ServoraSelect`, `PhoneInput`, ScheduleQuickControls | Covered by DESIGN.md; codify alongside P-02. | 3 |
| P-13 | **Rhythm** (spacing scale, density, icon use, motion) | Tokens, No-Container-Stack Rule, motion rules | Spacing between regions is chosen per screen. | 3 |
| P-14 | **Operational Workflow Stepper** (İş Yaşam Döngüsü Göstergesi / Workflow Lifecycle Stepper) — **OPNEX signature pattern** | UI-005 (directly below the heading on both viewports; below 64rem: one-row compact expandable strip with five phase markers and `3 / 5 · Uygulanıyor`, expanding vertically; desktop at/above 64rem: horizontal five-step stepper when space permits, with the existing DESIGN.md narrow-space/reflow fallback, not the mobile collapsed default; attention in Delay Amber with `Dikkat gerekiyor` and an icon, never Critical Red or Ant `error`), DESIGN.md Job lifecycle guidance, owned `WorkflowSteps` (`.servora-workflow-steps`; consumers `JobDetail`, `WeeklyReportDetail`), `job-detail-mobile-priority-geometry.mjs` in `smoke:responsive` | Accepted and guarded; no divergence claimed. Risk is erosion: a new workflow building its own stepper or a redesign that drops the ordered list, `aria-current="step"` or text/icon channels. | 1 (codify and protect) |

Wave 1 targets the mistakes the owner corrects most often. Owner-approved wave 1 order: **P-05** (first card, from UI-STANDARD-001 revision 3), **P-01**, **P-02**, **P-03**. Each family can be its own slice. **P-14** is added to wave 1 by the owner as a protected signature pattern: its card codifies the accepted UI-005 and DESIGN.md rules alongside the first cards and adds no new behavior. Its use for another workflow follows that workflow's own accepted lifecycle decision; UI-007 still forbids copying the JobCard detail order to other record types.

## 6. How a UI task starts (owner-approved; enters AGENTS.md §15 in S2)

1. Load the vendored `impeccable` skill (UI-008) and read PRODUCT.md, the DESIGN.md sections the task needs including the catalog, UI-001, UI-007 and the applicable feature gate. This applies to every agent host, not only Claude Code: a host that does not discover `.claude/skills/` automatically (for example Codex, Gemini or OpenCode) reads the pinned repository copy `.claude/skills/impeccable/SKILL.md` directly, its OPNEX scope section first, and the `reference/` files the task needs. A user-level copy in another host is not the project baseline. Use `modern-web-guidance` for platform API choices when the host provides it (recommended, not required; §8).
2. Write a short **screen spec** in the PR or plan: screen type, regions in order, the catalog pattern for each region and the owned component used.
3. Build with the owned components and patterns. Do not add a new `*-actions`/strip/overflow implementation or custom ARIA protocol outside the owned layer.
4. If no pattern fits, stop and write a **pattern proposal** (card format, §4) for owner approval. A feature may ship a registered local exception only with owner approval.
5. Review with impeccable `critique`/`audit` as a lens, then provide UI-003 rendered evidence and pass the guards. Record the four-field PR summary (UI-STANDARD-001 §6.4) plus the pattern IDs used.

## 7. Guards and the pattern fixture

- **Pattern fixture (living reference, owner-approved approach).** One deterministic fixture page per wave, rendered by the existing Playwright tooling with real providers, tokens and CSS and synthetic data, in the style of `web/scripts/messaging-geometry-fixture.tsx`. It is not a production route and adds no dependency. It doubles as the visual reference agents compare against and as the component-level regression baseline (principle 3).
- **Contract tests** for each accepted card where an objective rule exists, next to the existing `*-contract.test.*` files.
- **Scoped ratchet** (UI-STANDARD-001 G-06): new action-group, strip, overflow or tab implementations outside the owned layer fail; existing ones are registered exceptions with IDs.
- **Readiness order.** A guard may only require an owned component or adapter that already exists and has passed its readiness gate (tests, fixture entry, owner approval). In S4 the ratchet freezes the current set of implementations and blocks new parallel ones; it does not force consumers onto a component that S5 has not built yet. A rule that requires such a component activates in the slice that delivers it, after its readiness gate. Until then an existing implementation stays a registered exception, not a failure.
- **E0-L** always-on guard for the RESCUE-006/B compactness gain (UI-STANDARD-001 §6.1). It needs separate CI approval.

## 8. Owner decisions (2026-12-03)

The product owner chose the following in the review session for this revision. Decisions 7 and 8 were added later the same day. They settle the structure of the work; card wording and every implementation slice still need their own approval.

| # | Decision | Choice |
| --- | --- | --- |
| 1 | Catalog location | A `Pattern catalog` section in DESIGN.md, one card per pattern. DESIGN.md stays the single authority; a later split needs its own DECISIONS.md record. |
| 2 | Wave 1 scope and order | P-05 view selection (first card, from UI-STANDARD-001 revision 3 D01–D10), then P-01 action groups, P-02 form anatomy, P-03 page header and context. |
| 3 | Owned layout primitives | Allowed when a pattern cannot be expressed with existing components and CSS contracts: one component per slice, with tests and explicit owner approval. Button stays a CSS class contract. |
| 4 | `modern-web-guidance` | Recommended when the host provides it; not required and not vendored. No separate adoption decision. |
| 5 | Pattern fixture | Deterministic Playwright fixture under `web/scripts/` with real providers, tokens and CSS and synthetic data; no production route and no new dependency (§7). |
| 6 | UI task start procedure | The five steps in §6, added to AGENTS.md §15 in S2. |
| 7 | Signature pattern | The Operational Workflow Stepper (İş Yaşam Döngüsü Göstergesi / Workflow Lifecycle Stepper) is an OPNEX signature pattern: P-14, protected (principle 7) and codified in wave 1 without new behavior. |
| 8 | Cross-host skill baseline | Every agent host reads the pinned `.claude/skills/impeccable/` copy; hosts without automatic discovery read its `SKILL.md` directly (§6 step 1). |

The accepted catalog decision is recorded in DECISIONS.md under the next free UI ID in S2, after UI-008 ([#597](https://github.com/emrahozcelik/servora-med/pull/597)) merges, so that the IDs do not collide.

## 9. Delivery sequence

| Stage | Deliverable | Gate |
| --- | --- | --- |
| S0 | `impeccable` vendored and scoped (UI-008, #597). | Owner review and merge. |
| S1 | Decisions in §8. | **Done 2026-12-03.** |
| S2 | Docs PR: DECISIONS.md catalog record, DESIGN.md catalog section with wave-1 cards (P-05, P-01, P-02, P-03 and the protected signature P-14) built from existing accepted rules; AGENTS.md §15 start procedure, including the cross-host instruction to read the pinned skill copy. impeccable `document`/`critique` may be run read-only as input; its output is a proposal, not a DESIGN.md rewrite. | Owner approves card wording; links and doc checks. |
| S3 | Read-only audit of wave-1 families across live routes and roles; findings classified PASS / FAIL / NOT_APPLICABLE / NOT_RUN / PROPOSAL. | No code change. |
| S4 | Guards: E0-L, wave-1 pattern fixture, ratchet with exception register. The ratchet blocks new parallel implementations only; it requires no component that S5 has not delivered (§7 readiness order). | Separate CI approval; deliberate-regression proof. |
| S5 | Owned components for confirmed gaps, one per slice, with tests and fixture entries. A guard that requires the new component switches on in the same slice, after its readiness gate. | Scoped authorization; readiness gate; existing UI and domain gates. |
| S6 | Incremental screen adoption; waves 2 and 3 repeat S2–S5. | Separate authorization per slice; UI-003 evidence; preserve accepted screens. |

Stages S3-C, S4, S5 and S6 are superseded by the per-pattern packets in §12 (owner decision 2026-12-06). The rows above stay as the original record.

All stages after S1 stay HOLD until separately authorized. Coordinate shared files (`styles.css`, `web/src/ui/`, DESIGN.md) with parallel ENG/SALE/RESCUE work.

## 10. Relationship to UI-STANDARD-001 revisions 1–3

[2026-12-03-ui-standard-001.md](2026-12-03-ui-standard-001.md) remains the reviewed, detailed input for **P-05 view selection and control strips** and for the shared enforcement ideas reused here (E0, G-06 ratchet, four-field PR record, D10 correction closure). Three review rounds ended with `ACCEPTABLE` for that scope. This plan widens the work from control strips to the full pattern catalog the owner asked for; it does not reopen D01–D10.

## 11. Verification and limits

Source counts were taken with `grep` on `733f80e`; they are inventory signals, not rendered findings. No build, test, Playwright, assistive-technology or production check was run. No binding document, code, CI or migration is changed by this plan.

## 12. Delivery restructure (owner decision 2026-12-06)

Whole-app stages are replaced by per-pattern end-to-end packets in wave-1 order. This changes sequencing only; it creates no implementation authorization.

- **S3-B closes at S3-B2.** The High/Medium scope (#612) is the audit baseline. S3-B3 (remaining Low rows, denied-role rows, X01–X06) moves to the backlog, except the rows a pattern packet needs: each packet captures the Low rows carrying its pattern ID before its assessment. Low rows that are not run are not complete.
- **The S3-B harness is frozen.** `web/scripts/ui-009-s3b-audit.mjs` and its fixtures, publisher and committed run records stay as a regression tool and are reused with `--rows` for before/after evidence. New harness capabilities need owner approval.
- **S3-B4 visual review is per packet.** There is no wholesale full-visual review; each packet reviews only its own rows.
- **Packet order.** P-05 → P-01 → P-02 → P-03. P-14 stays protected: codified, no new behavior.
- **Packet steps.** (A) capture the packet's missing Low rows, then assess its rows from existing evidence with findings PASS / FAIL / NOT_APPLICABLE / PROPOSAL and owner sign-off; (B) guards for that pattern (fixture, contract test, ratchet entry; CI changes need separate approval); (C) owned component work, one component per slice; (D) pilot screens; (E) rendered before/after evidence and owner visual approval.
- **Every packet step needs its own authorization.** Runtime code, CI, migration and production stay HOLD until authorized. Cheap execution goes to model-fleet workers; the lead owns contracts and review.

| Packet | Pattern | Order | Plan |
| --- | --- | --- | --- |
| P-05 | View selection and control strips | 1 | [Closed, owner accepted](2026-12-06-ui-009-p05-packet.md#closeout--2026-12-06) |
| P-01 | Action groups and command placement | 2 | [CLOSED — measured scope, tracked exceptions](2026-12-08-ui-009-p01-closeout-review.md), owner accepted 2026-12-11 |
| P-02 | Form anatomy | 3 | HOLD. [Shared overlay-focus correction](2026-12-11-p02-overlay-focus-webkit-tracking.md) is the first prioritized implementation slice. P3 drawer focus-frame tracking stays open. |
| P-03 | Page header, return and context | 4 | Planned |
| P-14 | Operational Workflow Stepper | — | Protected; no packet (codified, no new behavior) |
