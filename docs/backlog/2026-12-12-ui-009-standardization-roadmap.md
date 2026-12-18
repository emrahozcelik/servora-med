# OPNEX UI/UX standardization — program roadmap, history and next steps

- Wave 2 closed in measured scope on review of [#701](https://github.com/emrahozcelik/servora-med/pull/701) at `fa96fed`. The 16 December design baseline was main `1c617ef`.
- Wave 2 checkpoint, 14 December 2026, main `e9d237e4a12d2025bfebd4da10d8e5227eeef6cd`. P-06 checkpoint at `6e15c434c56b6454d431cb8b819506c308215e55`. P-04 checkpoint at `a8e849bbcb9c57dc48bbeb010d95dd0a6c68902b`. Wave 1 checkpoint, 13 December 2026, main `4d93c075dce68d4c7c6a4f49525751f67abd6f85`. The 12 December snapshot used `de296e63185e70ba05b3c74e2faff8492356968c`.
- Workstream: UI-STANDARD-001 → UI-008 / UI-009 and the per-pattern delivery packets.
- **[Wave 1 CLOSED in measured scope](2026-12-13-ui-009-wave-1-closeout.md)** · P-05, P-01, P-02 and P-03 CLOSED · P-14 PROTECTED. **[P-04 CLOSED for three list pilots](#72-wave-2-progress)** · **P-06 CLOSED in measured scope.** **[P-07 CLOSED in measured scope](2026-12-14-ui-009-p07-screen-states.md)** · **[P-08 CLOSED in measured scope](2026-12-14-ui-009-p08-feedback-confirmation.md)**. **[P-09 CLOSED in measured scope](2026-12-16-ui-009-p09-detail-sections.md)**. **[P-10 CLOSED in measured scope](2026-12-16-ui-009-p10-dashboard.md)**. **[P-11 CLOSED in measured scope](2026-12-16-ui-009-p11-signals.md)**. **[P-12 CLOSED in measured scope](2026-12-16-ui-009-p12-inputs.md)**. **[P-13 CLOSED for three pilots](2026-12-16-ui-009-p13-rhythm.md)**. All 13 delivery packages are closed within their measured scopes. Screen coverage and open exceptions are tracked separately. P-14 stays protected outside that count.
- This is the program-level reading entry point, not a second design system, a new policy authority, a deployment plan or an authorization to implement. Accepted decisions and feature contracts govern. The [original catalog plan](2026-12-03-opnex-ui-pattern-catalog.md) retains the history of scope and sequencing; [DECISIONS.md UI-009](../../DECISIONS.md#ui-009-opnex-ui-pattern-catalog) records the binding decisions and amendments. The [OPNEX roadmap and decision log](2026-12-09-opnex-roadmap/README.md) remains the cross-workstream authority.

**18 December 2026 · main `ba340c6`.** Use the [catalog table](../../DESIGN.md#pattern-selection-by-screen-and-region) to choose a pattern. P-06.5 remains part of P-06. [#740](https://github.com/emrahozcelik/servora-med/pull/740) merged at `504d162`. [#758](https://github.com/emrahozcelik/servora-med/pull/758) added [draft protection](2026-12-17-ui-009-form-guard-inventory.md) and passed [main CI](https://github.com/emrahozcelik/servora-med/actions/runs/50247019059) including packaging. The [K-4 archive](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-k4-evidence-ba340c6) links the P-13 and [step 7](../evidence/ui-009-step7/README.md) captures to their own measured revisions.

## 1. Why we are doing this

**OPNEX — Bütünleşik Kurumsal Operasyon Yönetim Platformu** is an integrated enterprise operations management platform, not simply an ERP or CRM. Its current product serves medical and dental B2B operations. Customers, products, visits, sales, deliveries, staff, work, reports and approvals should be experienced as connected tasks over canonical records, not unrelated modules with unrelated interface conventions. See the [OPNEX vision](../product/opnex-vision.md) and [PRODUCT.md](../../PRODUCT.md); future modules are directions, not authorized scope.

The original problem was not the absence of a visual theme. OPNEX already had an accepted design language, tokens, shared UI components and workflow-specific rules. But a contributor could still invent a new header layout, button order, filter strip, dialog or error treatment for every new feature. The owner repeatedly had to correct the same placement and interaction problems. RESCUE-006/B exposed this gap even after valuable compactness and navigation improvements had been accepted. [UI-STANDARD-001](2026-12-03-ui-standard-001.md) documented the problem and reviewed proposals.

**The objective is to turn the accepted design language into repeatable, owned, testable interaction patterns.** A contributor beginning from a fresh checkout must be able to select the appropriate pattern, understand its responsibilities and implement it correctly without needing a private chat history or another owner correction. A newly discovered general requirement should be evaluated once, accepted by the owner, recorded and reused.

This is not a campaign to make all screens look identical. Screens compose shared patterns according to the work users perform.

| User / stakeholder | Intended outcome |
| --- | --- |
| Field staff | Find the next relevant action quickly on a phone; enter facts once; reach and understand every control; keep valid work when connectivity fails; know whether a submission is pending, rejected, uncertain or confirmed. |
| Manager | See work status, risks, assignment and decision context before acting; compare alternatives without losing the record or draft; approve or recover work with clear consequences and safe role-aware actions. |
| Administrator | Predictable controls for maintaining users, products, customers and settings; clear permission boundaries, confirmations and recovery from errors. |
| Product owner | Accept a durable rule once rather than correct each new screen separately; distinguish legitimate domain exceptions from drift; review concrete before/after evidence. |
| Engineering and agents | Reuse a known owner, semantic pattern and verification contract; reduce parallel implementations, repeated refactors and repeated investigation of already resolved regressions. |

The design direction is reliable, plain and orderly. Preserve UI-007's six screen principles: **status-first, action-oriented, progressive disclosure, context-aware, connected navigation and responsive composition**. The operations dashboard, a standard record list, an intervention queue, a detail screen, a form and a report have different purposes. A primary action, workflow phase or warning must communicate actual domain state, not merely visual prominence.

### Non-goals

- No universal page template, wholesale redesign, new visual identity, framework, dependency, generic form/workflow engine or React Button wrapper.
- No mass migration of already accepted screens or blanket rejection of existing local variants. A not-yet-ready shared component is not mandatory.
- No change to business rules, roles, authorization, JobCard lifecycle, canonical data, idempotency, approval, risk or receipt semantics merely to standardize the UI.
- No fake progress, arbitrary pixel targets, hidden required information, or duplicated commands to achieve visual compactness.
- No assumption that a capture, green CI, source count, or a closed pattern packet proves application-wide accessibility, every state/role/device, or production readiness.

## 2. The architecture of the standard

| Layer | Responsibility | Authority / implementation |
| --- | --- | --- |
| 1 — Design language | Colors, semantic tones, type, spacing, touch sizes, motion and visual direction. | [DESIGN.md](../../DESIGN.md), [PRODUCT.md](../../PRODUCT.md), UI-001, visual tokens and production CSS. |
| 2 — Pattern catalog | Choose a pattern for a region; define applicability, anatomy, behavior, accessibility, content, exceptions and references. | [DESIGN.md Pattern catalog](../../DESIGN.md#pattern-catalog); accepted cards under UI-009. |
| 3 — Owned implementation | Shared components, hooks, CSS and adapters own mechanics and interaction. Consumers own domain state, routes, queries, permissions and composition. | `web/src/ui/`, `web/src/ui/antd/`, owned shell/feature components and existing CSS contracts. |
| 4 — Verification and governance | Guard the reusable contract at its owner; verify consumer integration; record source-bound evidence, exceptions and approval. | Contract tests, responsive/geometry runners, UI-003 rendered evidence, existing CI and separate owner-approved guard work. |

Read [AGENTS.md §15](../../AGENTS.md#15-document-authority-and-reading-map), applicable product/feature decisions, PRODUCT.md, DESIGN.md, UI-001/007/008/009 and the feature gate before UI work. The pinned [impeccable skill](../../.claude/skills/impeccable/SKILL.md) is the shared cross-host review baseline, scoped to OPNEX; optional host-provided modern-web-guidance can inform platform APIs. Neither tool makes policy or acceptance decisions. The [Wave 1 reference gallery](../ui/pattern-catalog/wave-1/README.md) illustrates the five accepted cards, not a replacement for actual rendered evidence.

## 3. How we arrived here — completed foundation

| Period / stage | Work completed | Durable record |
| --- | --- | --- |
| Before UI-009 | UI-001 visual direction, UI-003 real-render evidence, UI-004 contextual creation and return, UI-005 job lifecycle priority, UI-007 screen types and decision surfaces. The RESCUE-006/B improvement exposed the need for repeatable guards across features. | [UI decisions](../../DECISIONS.md), [#559](https://github.com/emrahozcelik/servora-med/pull/559), [RESCUE-006/B follow-up](../evidence/rescue-006b-followup/README.md), [#589](https://github.com/emrahozcelik/servora-med/pull/589) |
| Dec 3 — S0/S1 | Reviewed UI-STANDARD-001 revisions 1–3 (control strips, semantics, compactness, context and enforcement); owner widened revision 4 to a 14-family catalog. UI-008 fixed inconsistent agent skill baselines by pinning and scoping impeccable. | [#595](https://github.com/emrahozcelik/servora-med/pull/595), [#597](https://github.com/emrahozcelik/servora-med/pull/597), [original catalog](2026-12-03-opnex-ui-pattern-catalog.md) |
| Dec 5 — S2 | Owner accepted UI-009 and the five Wave 1 cards (P-05, P-01, P-02, P-03 and protected P-14). Added the catalog and UI-task procedure; created the reference gallery. | [#600](https://github.com/emrahozcelik/servora-med/pull/600), merge `bae2fb7`, [gallery](../ui/pattern-catalog/wave-1/README.md) |
| Dec 5 — S3-A | Read-only inventory of routes, roles, screen types, action groups, strips, forms, headers and stepper use. Historical baseline: 46 screens plus three redirects; 45 product form/decision surfaces distinct from five owned primitive types. Source inventory, not defects or rendered verdicts. | [#608](https://github.com/emrahozcelik/servora-med/pull/608), merge `e8cb841`, [S3-A inventory](../evidence/ui-009-s3a-inventory/README.md) |
| Dec 5–6 — S3-B1/B2 | Established deterministic actual-App/AppShell capture harness and route/role/state/viewport matrices; closed High/Medium audit scope. Original matrix: 144 route/role rows plus six redirect/state rows and 45 surfaces = 195 identities. Counts are historical, not current whole-app PASS. | [#612](https://github.com/emrahozcelik/servora-med/pull/612), merge `ac14523`, [S3-B audit and run records](../evidence/ui-009-s3b-audit/README.md) |
| Dec 6 — delivery restructure | Owner replaced the remaining whole-app S3-C/S4/S5/S6 sequence with per-pattern end-to-end packets. Freeze the audit harness as a regression reference; capture missing applicable Low rows and assess only the current packet. | [Catalog §12](2026-12-03-opnex-ui-pattern-catalog.md#12-delivery-restructure-owner-decision-2026-12-06), UI-009 amendment |

The original stages remain valuable history, but their remaining tasks are not a second active queue. Each pattern now proceeds through (A) inventory/capture and assessment, (B) scoped guards, (C) owned component correction/readiness, (D) authorized pilot consumers, (E) measured before/after evidence and owner closure. No obligation to build a component when the existing contract suffices. Guard readiness precedes mandatory migration.

## 4. What is finished — Wave 1 delivery

### 4.1 P-05 — View selection and control strips

**CLOSED, owner accepted 2026-12-06.** See [packet closeout](2026-12-06-ui-009-p05-packet.md#closeout--2026-12-06) and [assessment](../evidence/ui-009-p05-assessment.md).

The problem was that route navigation, content tabs, list filters, one-shot commands and local scrolling often looked alike but had different semantics. Some controls used tab roles without tab behavior; settings keyboard navigation could remain trapped in the tabs. Overflow cues and passive remeasurement could interfere with visible selection, focus and scrolling.

| Slice | Delivered |
| --- | --- |
| #616 — assessment / limited Low coverage | 51 source use sites, D1–D5 decisions; eight Low routes captured only in populated settings at 390/1440 with keyboard probe (other states remain scoped backlog). |
| #617 — C1 | Hardened `HorizontalControlStrip`: independent start/end cues that do not cover text, minimal selected/focused reveal, passive measurements and manual scroll preservation. |
| #618 — C2a | `RouteNavStrip`: real links, named navigation, `aria-current="page"`, mobile scroll row, forward keyboard entry into settings forms; horizontal panel keys corrected in Intervention Center. |
| #619 — C2b | `PressedFilterStrip`: named native button group with `aria-pressed` for Users, Staff, staff/customer history, Documentation categories and Messaging views. Consumers preserve their own selection, counts, data and focus semantics. |
| #620 — closure | Owner accepted scoped visual comparison and shipped guard/evidence records. P-01 assessment became the next packet. |

Key evidence: 149 matched C2b case IDs/statuses, zero blocked; closeout source `8d45a660`; [main CI 47670318573](https://github.com/emrahozcelik/servora-med/actions/runs/47670318573) 9/9 and verified package recorded by the packet. Shared strip, route-navigation and pressed-filter contract tests shipped. This is scoped closure, not blanket replacement of all strips.

Remaining boundaries: P-03 subsequently placed report navigation below PageHeader. Preserve custom date-period behavior until separately reviewed. R13 quick-view parity remains protected and scheduling/availability strips and one-shot revision chips retain D5. General E0-L, G-06 ratchet, remaining S3-B3 states, physical-device and assistive-technology checks are not complete merely because P-05 closed.

### 4.2 P-01 — Action groups and command placement

**CLOSED — measured scope, tracked exceptions; owner accepted 2026-12-11.** The [final acceptance ledger](2026-12-08-ui-009-p01-closeout-review.md) owns the complete PR/CI/archive chain, route and surface verdicts; [packet baseline](2026-12-06-ui-009-p01-packet.md) retains the original assessment.

The program established consistent action priority and placement without changing permission or domain ownership. One primary action belongs to each responsibility region, not necessarily to an entire page. Secondary/cancel, primary and destructive controls retain their intended relationship in visual, DOM and natural keyboard order. Different forms may have different valid commands; shared layout and interaction rules do not invent a domain decision.

| Delivery | What changed |
| --- | --- |
| [#621](https://github.com/emrahozcelik/servora-med/pull/621), [#622](https://github.com/emrahozcelik/servora-med/pull/622), [#623](https://github.com/emrahozcelik/servora-med/pull/623) | Inline edit footers F26–F28, F40 manager recovery footer, role/action hierarchy review; Cancel → concrete primary where applicable, visual and keyboard parity. |
| [#624](https://github.com/emrahozcelik/servora-med/pull/624), [#630](https://github.com/emrahozcelik/servora-med/pull/630), [#634](https://github.com/emrahozcelik/servora-med/pull/634) | Shared confirmations/reason dialogs F33/F45, staff decision drawers F37/F43, meeting and sale-delivery drawers F41/F42; preserve safe initial focus, destructive semantics and owned dismissal. |
| [#635](https://github.com/emrahozcelik/servora-med/pull/635), [#636](https://github.com/emrahozcelik/servora-med/pull/636) | Weekly report removal F31; delivery actual-time helpers R22.1/F25. Staff-owned primary review command and secondary per-item actions; management actions retain existing permissions. |
| [#638](https://github.com/emrahozcelik/servora-med/pull/638), [#642](https://github.com/emrahozcelik/servora-med/pull/642) | Final A/B: calendar form, product/user/staff forms, drawer and intermediate breakpoint parity; shared consumers and mobile order checked. |
| [#644](https://github.com/emrahozcelik/servora-med/pull/644), [#646](https://github.com/emrahozcelik/servora-med/pull/646) | Final C/C2: visit-backed and standalone sale-create order; common mobile `.form-actions` direction, existing scoped thresholds preserved. |
| [#649](https://github.com/emrahozcelik/servora-med/pull/649) | F38/F39 isolated footer consistency and route-ownership distinction; active recovery remains F40. |
| [#653](https://github.com/emrahozcelik/servora-med/pull/653) — Option A | Shared authenticated mobile scroll clearance; short-screen and enlarged-text Chromium/WebKit evidence; closes measured G1/FD-1. |
| [#663](https://github.com/emrahozcelik/servora-med/pull/663) — D3-G | Two global compact-action min-height definitions now consume `--control-height`; measured 44/88 CSS px floor; updated inventory 34 files / 71 JSX sites; 148 original before/after pairs and 56 PM delta pairs. Closes measured G2/FD-2 and related sub-44 px findings. |
| [#664](https://github.com/emrahozcelik/servora-med/pull/664) — F32 | Weekly report hybrid sticky/static action layout based on measured AppShell geometry, safe area and usable content budget; follow-up corrected textarea clearance and desktop cleanup. 18/18 core cases, 120/120 textarea transitions and dynamic acceptance; closes measured G3a/G3b. |
| [#650](https://github.com/emrahozcelik/servora-med/pull/650), [#652](https://github.com/emrahozcelik/servora-med/pull/652), [#637](https://github.com/emrahozcelik/servora-med/pull/637) | D2/D3 and Final D/E evidence reconciliation, correct surface identities, all original packet identities accounted for; PEOPLE-001 #645 evidence transferred. Owner closure in `df9d07d`; #645 closed as duplicate without merge. |

The final F32 product merge `fcd40c5` had [main CI 48805818188](https://github.com/emrahozcelik/servora-med/actions/runs/48805818188) 10/10 and a verified release package. The later documentation merges recorded CI NOT_RUN under their docs-only skip-ci scope; they are not new package receipts.

| Final P-01 coverage | Capture disposition |
| --- | --- |
| 99 unique route/role identities | 94 CAPTURED; five source-based NOT_APPLICABLE |
| 43 unique surfaces | 41 CAPTURED; two NOT_APPLICABLE_FOR_HARNESS |
| Total 142 original identities | All reconciled; not 142 unconditional PASS results |

Final D archive: [permanent Release](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-final-d-evidence-3579055), 280 manifest hashes. Final E: 204 original cases (202 CAPTURED, two harness N/A) plus 29 targeted cases and a [post-F32 replay](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-final-e-post-f32-delta-82fe657) whose measurements match byte-for-byte. P-01 is closed under the measured verdicts in the ledger, not a claim about every role/state or all future changes.

### 4.3 P-14 — Protected OPNEX signature, not a redesign packet

The **Operational Workflow Stepper / İş Yaşam Döngüsü Göstergesi** is part of the OPNEX identity. [DESIGN.md P-14](../../DESIGN.md#pattern-catalog), UI-005 and the existing `WorkflowSteps` own the contract. It shows the actual ordered JobCard journey: Atandı → Kabul edildi → Uygulanıyor → Yönetici kontrolü → Tamamlandı. Mobile uses the compact expandable strip; desktop uses the horizontal steps when space permits, with the accepted reflow fallback. Keep the below-heading placement, text/icon channels, current-step semantics and Delay Amber attention state. It is not AppShell navigation, an editable wizard, a progress percentage or a command surface.

P-14 was codified in Wave 1. Existing JobDetail/WeeklyReportDetail and compact list/board semantics remain protected. Changes or new workflow mappings require a separate explicit owner decision; later packets must not reinterpret it to achieve visual uniformity.

## 5. Current handoff and unresolved work

The [P-02 owner closeout](2026-12-12-ui-009-p02-overlay-focus-plan.md#owner-closeout--13-december-2026) covers all four slices. The [Wave 1 record](2026-12-13-ui-009-wave-1-closeout.md) connects those decisions to the P-03 merge and package.

| Item | Disposition / owner |
| --- | --- |
| Four active PM-DRAWER-RETRY WebKit cases | PASS within measured P-02.1 scope. The original P-01 NOT PASS records and its limited exception remain historical. |
| Two latent F39 and two live F40 desktop native reverse-focus cases | NOT PASS in the measured macOS WebKit profile. The owner accepted all four as open exceptions for low-priority [P-12 tracking](2026-12-12-p12-native-date-time-keyboard-follow-up.md). The candidate F39 retry loading handoff passed separately. |
| Focus return after dismissal — F26, F27, F28, F30, F35 and F43 | NOT_RUN in the current assessment. [S3-B observations](../evidence/ui-009-s3b-audit/README.md#observations-to-pass-to-s3-c-not-verdicts) recorded focus falling to `body`. Recheck each [form and dismissal path](2026-12-12-ui-009-p02-overlay-focus-plan.md#21-focus-return-inventory-for-p-02) separately from the six WebKit cases. |
| F40/F36 outline clipping | CLOSED for the [P-02.2 sample](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p02-2-evidence-68549f36). The four native reverse-focus exceptions above remain separate. |
| NAV-200 | OPEN, separate AppShell label/reflow follow-up. No automatic inclusion in P-02.1 or P-03. |
| R37 reverse traversal and actual page-2 load | NOT_RUN; forward/geometry scope alone was accepted. Preserve this evidence limit; assess under the relevant later packet/feature gate. |
| Remaining S3-B3 Low/denied-role and X01–X06 states | Some rows were superseded by P-05/P-01 packet captures; reconcile the current inventory and per-packet ledgers before running anything new. Unmeasured predicates stay NOT_RUN. Do not treat the old S3-B README totals as the latest global completion percentage. |
| Login F17 and operator login F18; other form/auth states | P-02 inventory, outside the 43 P-01 surfaces. Capture when applicable; operator/forced-password states keep their own contracts. |
| General E0-L / G-06 / fixture and guard readiness | Separate proposed work; scoped tests and responsive smoke exist, but program-wide guard/ratchet readiness has not been accepted. |
| Native/device/assistive-technology coverage | Engine and CSS-font simulations are not actual-device or screen-reader certification. Record missing native checks explicitly and agree an acceptance plan where relevant. |

The six original WebKit IDs and historical results are preserved in [overlay-focus tracking](2026-12-11-p02-overlay-focus-webkit-tracking.md). Measured verdicts and owner decisions are recorded in the [P-02 plan](2026-12-12-ui-009-p02-overlay-focus-plan.md).

### Related work that must stay separate

- **UI-010 Slice 1:** [#660](https://github.com/emrahozcelik/servora-med/pull/660) merged the accepted JobDetail/F40 clean-refresh and protected edit-session pilot. Preserve canonical/draft separation, explicit refresh/review, failed-read messaging and ARC-001 identity. Broader legacy three-way reconciliation, VERSION_CONFLICT editor-closure behavior, HTTP 200 terminal/eligibility reconciliation and changed-field highlighting remain separately held follow-up, not implied by P-02. See the [UI-010 proposal and contract](2026-12-09-ui-clean-state-auto-refresh-proposal.md) and [Slice 1 evidence](../evidence/ui-010-slice1/README.md).
- **PEOPLE-001 and PM:** #643, #661 and #662 are feature integration, not additional UI-009 pattern closures. Their targeted evidence was reconciled in P-01; preserve source-bound avatar/photo grouping, role/feature-flag behavior, exact retry identity and receipt contracts. Merged code does not assert current production activation.
- **ENG / Connected Workflows:** reuse accepted P-02 form behavior before ENG-UI-A as required by K4 in the [overall OPNEX roadmap](2026-12-09-opnex-roadmap/README.md); that roadmap does not require waiting for P-03. Backend/ENG/SALE/RESCUE delivery and operations retain their own gates. Coordinate shared CSS, shell, form and fixture changes with those workstreams. Do not use this UI roadmap to override R1, BR, migration, release or observation/cohort decisions.

## 6. Full pattern roadmap — all 14 families

The Wave 1 cards are accepted policy. A card's acceptance is not the same as its implementation readiness or packet closure. The accepted Wave 1 delivery order is **P-05 → P-01 → P-02 → P-03**, with P-14 protected throughout. Later measured outcomes cover the named pilots. The P-06.5 amendment applies across modules to new and changed searches.

| Wave | Pattern | Status at this snapshot | Intended result / next step |
| --- | --- | --- | --- |
| 1 | P-05 — View selection and control strips | CLOSED (Dec 6) | Shared layout and correct route/tab/filter semantics; preserve approved exceptions and scoped evidence. |
| 1 | P-01 — Action groups and command placement | CLOSED (Dec 11, measured scope) | Predictable role-aware priority, footer/visual/DOM/keyboard order, responsive touch targets and clearance. Retain tracked exceptions. |
| 1 | P-02 — Form anatomy and decision surfaces | CLOSED in measured scope | [Focus, validation and state pilots](2026-12-12-ui-009-p02-overlay-focus-plan.md). Preserve P-12 exceptions. |
| 1 | P-03 — Page header, return and context | CLOSED in measured scope | [#690 routed evidence](../evidence/ui-009-p03/README.md) covers identity, return and report composition. |
| 1 | P-14 — Operational Workflow Stepper | PROTECTED | Keep signature behavior and domain-owned state. No new implementation packet. |
| 2 | P-04 — Lists, rows, cards and row actions | CLOSED for three pilots | [#694 evidence](../evidence/ui-009-p04/README.md). Retain domain-specific rows, separate commands and ServoraListPagination. Other lists, queues and bulk operations are outside this result. |
| 2 | P-06 — Search and filters | CLOSED for two pilots | [#697 evidence](../evidence/ui-009-p06/README.md). One owner-accepted P3 for the temporary date draft. |
| 2 | P-06.5 — Live search | [Merged](../evidence/ui-009-p065/README.md) · [#733](https://github.com/emrahozcelik/servora-med/pull/733) `143283d` and [#737](https://github.com/emrahozcelik/servora-med/pull/737) `a032ca0` | [Cross-module default](../../DESIGN.md#p-065--live-search) for new and changed search. Supersedes the Jobs submit requirement in #697. |
| 2 | P-07 — State surfaces | CLOSED for four slices | [#699 acceptance](../evidence/ui-009-p07/README.md). Preserve session checks, render-time scope and independent reads. |
| 2 | P-08 — Feedback and confirmation | CLOSED in measured scope | [#701](https://github.com/emrahozcelik/servora-med/pull/701) · [Closure record](2026-12-14-ui-009-p08-feedback-confirmation.md) · [Evidence](../evidence/ui-009-p08/final-review/). |
| 3 | P-09 — Detail sections and progressive disclosure | [CLOSED in measured scope](2026-12-16-ui-009-p09-detail-sections.md) · #716 | Domain-specific section order, readable facts and meaningful disclosure; reuse existing detail primitives. Do not force JobCard layout onto other records. |
| 3 | P-10 — Dashboard and metrics | [CLOSED in measured scope](2026-12-16-ui-009-p10-dashboard.md) · #721 | Operations/decision center, truthful metric context, drill-in and connected navigation; use existing MetricStatistic and canonical counts. No decorative analytics or invented zero values. |
| 3 | P-11 — Status, priority and badges | [CLOSED in measured scope](2026-12-16-ui-009-p11-signals.md) · #725 | Codify already-owned StatusChip/PriorityChip and Two-Channel Rule; keep risk, priority, lifecycle and attention distinct. |
| 3 | P-12 — Inputs beyond text | [CLOSED in measured scope](2026-12-16-ui-009-p12-inputs.md) · #727 | [Native date/time keyboard follow-up](2026-12-12-p12-native-date-time-keyboard-follow-up.md) starts with installed Safari and a physical keyboard. Preserve the existing WheelDateTimeField, ServoraSelect, PhoneInput and scheduling contracts. |
| 3 | P-13 — Rhythm | [CLOSED for three pilots](2026-12-16-ui-009-p13-rhythm.md) · [#740](https://github.com/emrahozcelik/servora-med/pull/740) | Consistent spacing, density, typography/icon use and meaningful reduced-motion behavior; work within tokens and No-Container-Stack Rule, not a visual redesign. |

Wave 3 closed all five packages in measured scope. P-12 retains four native keyboard exceptions.

## 7. What we will do next

### 7.1 Wave 1 handoff

The [P-02 closeout](2026-12-12-ui-009-p02-overlay-focus-plan.md#owner-closeout--13-december-2026) records shared focus, drawer visibility, form validation and state transitions. Preserve editable drafts with blocked writes during conflicts, explicit retries after uncertain outcomes and late-save refresh without dismissing a newer drawer.

The [P-03 evidence](../evidence/ui-009-p03/README.md) covers five surfaces. Keep a single route identity, explicit validated return with role-safe fallback, separate hierarchy and return, and the accepted report navigation. Preserve Intervention Center context and P-14. Use the [existing inventory](../evidence/ui-009-s3a-inventory/p05-p03.md) as a historical reference when checking additional routes.

### 7.2 Wave 2 progress

**P-04 closed in measured scope, 14 December.** [#694](https://github.com/emrahozcelik/servora-med/pull/694) merged after [PR CI](https://github.com/emrahozcelik/servora-med/actions/runs/49165936302) passed all nine applicable jobs. The merge tree `5cf992ad4f1e663e89ad78a86aa82554383c311f` matches reviewed head `19edb16d11c66e0a8648f138faf9929c7070e4f5`. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/49228142787) passed 10/10 including packaging. [Artifact 16724274710](https://github.com/emrahozcelik/servora-med/actions/runs/49228142787/artifacts/16724274710) verified locally. ZIP SHA-256 `9137ac222c9f21f264aee85d06f235370072290b7b19f2cb420554cb5b7be850`, tar.gz SHA-256 `43ecdd7f3e75b195332f8d74fb562ca501cf185708c0921f4ab76ee285af2677`.

| Pilot | Accepted result |
| --- | --- |
| P-04.1 Customers | Name leads. Status and location precede separate staff and contact facts. “Olası yinelenenler” covers navigation, title and accessible wording. Technical keys stay stable. |
| P-04.2 Staff | Explicit manager, inactive marker and reachable 390 px pager after scrolling. Status and page survive the tested in-screen profile return. |
| P-04.3 Jobs | Title and versioned commands are separate targets. Delivery quantity follows type, server lateness follows schedule. P-14 and priority semantics stay intact. |
| P-04.4 Reuse and verification | Keep existing pagination, tokens and status components. Customer and staff rows keep blank-space navigation. Jobs retain a title-only detail link. No new shared card. |

[Acceptance record and limitations](../evidence/ui-009-p04/README.md) · [Measurements](../evidence/ui-009-p04/results.json). The 28 Chromium samples and journeys include seven AppShell modes per list, actual second pages using synthetic responses, role-sensitive navigation and a filtered page-two command return. The 77 sampled pointer targets cover 44/88 CSS px. Final independent review closed both P2 and both P3 observations. No general device, installed Safari, assistive technology, real zoom or server authorization claim. Retain NAV-200 and the existing P-12 exceptions.

**P-06 closed in measured scope, 14 December.** [#697](https://github.com/emrahozcelik/servora-med/pull/697) merged with [nine applicable PR checks](https://github.com/emrahozcelik/servora-med/actions/runs/49242198550) on `693e27933ce5c5cf2739cc0a36363255f5aa702f`. Reviewed and merged trees match at `44f40b37262072680e14c8e8b73e9ab37486e602`. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/49253116712) passed 10/10 on `6e15c434c56b6454d431cb8b819506c308215e55`. [Artifact 16737181083](https://github.com/emrahozcelik/servora-med/actions/runs/49253116712/artifacts/16737181083) verified locally. ZIP SHA-256 `a602b163d4ff65d8631669b9cb037f2b5c8167af2585022c6b0a59d3763dc296`, tar.gz SHA-256 `f721c57b1772d32f4ea007134e311edec614c865adc313d5e9e858c8f6b35a5d`.

[Measured evidence](../evidence/ui-009-p06/README.md) covers 22 Chromium and Playwright WebKit journeys, 201 target samples, 74 screenshots and 28 P-04 regression journeys. The two original pilots measured live customer search and explicitly submitted job search. P-06.5 subsequently made Jobs text search live. Advanced criteria keep their separate apply action. Applied criteria, independent removal, page reset, scoped clearing and validated contextual returns were checked. Staff status remains a control. Hydrogen High review on the final head closed the two P2 concerns with no P1/P2 outstanding. Native devices, installed Safari, real zoom, screen readers and live backend permissions remain unverified. Existing NAV-200 and P-12 dispositions stand.

**P3 accepted for now by the owner, 14 December.** On Geciken, enabling follow-up, editing a date, disabling and re-enabling follow-up within the same panel may restore the unsaved date. This saves re-entry. The overdue request excludes manual dates. Preserve the distinction between draft and applied criteria. Reassess if a hidden value affects query, badge or applied summary, or survives dismissal. [P-06 decision](2026-12-14-ui-009-p06-search-filters.md).

**P-07 closed in measured scope, 14 December.** [#699](https://github.com/emrahozcelik/servora-med/pull/699) merged as `e9d237e4a12d2025bfebd4da10d8e5227eeef6cd` after [9/9 applicable PR checks](https://github.com/emrahozcelik/servora-med/actions/runs/49283604283). The reviewed PR head `47e26270a7dc7f9003f41fa7c1ba5b9f65261806` and merge share tree `6b41384a1fb90b017a0051902b0120cd034a2cce`. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/49292037927) passed 10/10 including release-package. [Artifact 16755352307](https://github.com/emrahozcelik/servora-med/actions/runs/49292037927/artifacts/16755352307) verified locally. ZIP SHA-256 `3c2ae8158759dcea552424f092fea2b26ee1c88799da61a738741b7d0097ac4d`, tar.gz SHA-256 `80447abb16c9256b06c3551d38a5dfa99744a12be001d22d60caa742288c4398`.

[Four slices](2026-12-14-ui-009-p07-screen-states.md) cover loading and empty scopes, applied searches and access, intervention report freshness, and partial customer data. [Evidence](../evidence/ui-009-p07/README.md) includes 44 browser journeys, 14 session cases and six render-time regressions. HTTP 401 triggers the existing identity check. HTTP 403 clears the affected resource. Keep stale warnings through retry and treat unknown counts separately from zero. The C2 alignment regression was corrected with unchanged checks.

Keep customer filter editing, other reports and the staff request dependency split as separate follow-ups. Installed Safari, device and assistive technology evidence remains open. Preserve NAV-200, P-12 exceptions and P-14.

**P-08 CLOSED in measured scope.** [PR #701](https://github.com/emrahozcelik/servora-med/pull/701) on `feat/ui-009-p08-feedback` carries the four implementation slices (`1194fc9` P-08.1, `5a25797` P-08.2, `94af8ac` P-08.3, `b4eb328` P-08.4), acceptance/review fixes (`634c36a`, `624438e`) and the final-review fix (`972dc65`). The branch incorporated base `73202cb` at `9f147a3`. Final-review source commit `972dc65c786f61ece9b0d3857e917732ee535fff`; evidence commit `419feb9e89e2db24d3cf73bf463dc8733c29dd15` keeps the original `624438e` archive intact and adds `docs/evidence/ui-009-p08/final-review/` (70 Chromium/WebKit captures, `results.json`, `SHA256SUMS`).

Independent product review reproduced two P2 findings on the main-merged tree; both are closed in `972dc65` with persistent regression tests in `notification-center.test.tsx` (56 → 67 tests, 10/11 new tests fail on the pre-fix source):

- **P2-1 (closed) — stale DOM on visibility scope change.** `NotificationCenter.tsx` binds rendered list, badge, receipt, error, pending locks and related actions to the committed `visibilityKey` scope generation (P-07 `queryKey`/scope matching approach). The first committed DOM after `messaging:true → messaging:false` no longer contains the old message notification, badge, error or Popconfirm; the panel stays open, the user view is preserved and focus remains inside the panel.
- **P2-2 (closed) — stale navigation after scope change.** Existing `activationRef` and request-generation mechanisms are combined with the scope generation. Delayed successful or failed activation, dismiss and bulk clear (read/all) results and 401/403 responses from an invalidated scope produce no navigation, stale content, stale error or stale receipt in the new scope. No new general state-management infrastructure was added.

Verification on Node `v22.23.4`: build and bundle budget PASS (110 JS chunks); full web suite 314/314 files, **4.358/4.358 tests** PASS; P-08 browser acceptance **39/39 flows, 0 failures, 156/156 targets, 70 captures** PASS; `smoke:responsive` PASS; `smoke:c2` 116/116 checks across 40 surfaces PASS; P-02.4 21/21, P-03 35/35, P-04 28/28, P-06 22/22, P-07 44/44 and P-07 session 14/14 PASS. PM/V3 `job.outcome_review_requested` / `job.outcome_review_answered` notifications from current main are covered. Exact-head [hosted CI](https://github.com/emrahozcelik/servora-med/actions/runs/49355439919) passed 9/9 applicable checks on `419feb9` (release-package skipped, 0 failed). GitHub merged #701 at `fa96fed346730c41ac6939112733b8d502a67c26`. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/49375656014) passed 10/10 including release-package.

Unmeasured boundaries remain: physical devices, installed Safari, physical zoom, on-screen keyboard, screen readers/assistive technology and live PostgreSQL/Fastify authorization acceptance are `NOT_RUN` in the local synthetic run. The first committed DOM is verified in jsdom via React Profiler; visible persistence duration in a real browser was not measured separately. Documentation PR #700 and implementation PR #701 merged separately.

## 8. How we prevent regressions instead of repeatedly correcting screens

Scoped P-05 contracts, existing `ui-button-contract`, legacy-pattern tests, P-01 geometry/field-clearance checks and responsive smoke are concrete foundations, not proof that the original program-wide enforcement proposals are finished. See [UI-STANDARD-001 §6](2026-12-03-ui-standard-001.md#6-proposed-enforcement-and-evidence) and [catalog guard readiness](2026-12-03-opnex-ui-pattern-catalog.md#7-guards-and-the-pattern-fixture).

| Guard / work item | Expected responsibility | State |
| --- | --- | --- |
| G-01 layout/targets and G-04 actions | Real hit areas, focus/visual/DOM order, no occlusion or unwanted overflow, role/pending/destructive safety. | Existing scoped contracts and evidence; map and extend only as needed by each packet. |
| G-02 first-screen | Protect named accepted tasks on actual shell geometry and matched fixture; no universal pixel threshold. | Existing named geometry checks; E0-L quantitative compactness acceptance still proposed. |
| G-03 shared strip | Test edge cues, manual scroll, passive resize, reveal, focus and semantic adapters at their owner. | P-05 scoped contracts shipped; general coverage expansion separately assessed. |
| G-05 context | Authorized URL/view/return round trips, direct entry, reset, role/scope isolation and stale state. | Existing context tests and P-03 routed return checks. Recheck each new consumer. |
| G-06 scoped ratchet | Detect new unauthorized parallel implementation/use-site or selector expansion while preserving legitimate scroll and explicit existing exceptions. | Separate proposal, not general accepted enforcement. |
| G-07 evidence/review | Trace exact source, fixture, roles/states, actual rendering, measurements, CI, unresolved cases and owner acceptance. | Existing required evidence workflow; continue for every packet. |
| E0-L / E0-F | Lightweight always-on protection for named #589 compactness mechanisms and a measured threshold, plus full affected-feature acceptance. | E0-L readiness/CI change HOLD; E0-F and existing stricter rendered acceptance requirements remain in force. |

Proposed guard-readiness work: inventory actual coverage and duplicates first; use the existing Playwright/Vitest stack, no new dependency. For E0-L, measure clean matched-fixture first-action clearance and repeatability/cost, obtain owner-approved tolerance, demonstrate a deliberate wrap/stack regression and a distinct visible-but-less-compact regression fail the correct assertions, restore clean candidate and verify exact-head CI. Do not copy historical pixel numbers into a universal threshold. For G-06, record precise CSS selector/property/conditional context and TSX use-site identities with owner/reason/count, prove same-file additions and exception expansion are detected without banning valid table/calendar/slot scrolling. A guard cannot require a component that has not passed readiness. General CI changes, a fixture/ratchet expansion and new mandatory adoption each require separate scope acceptance.

## 9. Operating procedure for every new or changed UI

1. Start from current main; read the owning domain/design/feature contracts, accepted cards and pinned skill scope. Define a brief screen spec: screen type, role/task, ordered regions, applicable pattern IDs, owner components, state/command boundaries and any required exception.
2. Reuse existing owners. If a missing pattern or variant is found, classify the correction: existing-rule compliance, proposed general rule, or explicitly scoped feature exception. Propose missing shared behavior once; owner approves and records it in its actual authority. Do not silently widen scope or add another parallel component.
3. Establish matched evidence before changing existing behavior. Check applicable rows and source drift; reuse the frozen S3-B regression harness, with only authorized fixture changes or separate supplemental runners. Preserve old captures, manifest hashes and provenance. Inventory is not a defect; CAPTURED is not a verdict.
4. Make one small authorized change with focused tests and shared-owner readiness evidence. Protect business behavior and existing accepted visuals; verify relevant consumers, not just an isolated fixture. Use deterministic synthetic API data, never live customer records for acceptance.
5. Apply [UI-003](../ui/visual-review-workflow.md) and the [Connected Workflows gate](../features/connected-workflows-ui-acceptance.md). Cover actual AppShell, required role/state and breakpoint transitions; 320×800, 390×844, 768×1024, 1440×900, 200% text, calibrated 400% reflow and reduced motion where applicable. Measure keyboard (forward and reverse), actual visible focus, hit-test, touch, overflow, long Turkish labels, safe areas and applicable AT/device limitations. A component fixture supplements rather than replaces live routed evidence. Keep 44×44 CSS px interaction guidance and accepted scoped target contracts.
6. Record four PR fields: rule/scope; component/exception; source-bound test and visual evidence; NOT_RUN/unresolved/limits. Reviewer checks actual behavior, inspected evidence and domain safety independently. Skill advice and green CI are inputs, not acceptance.
7. Run required implementation tests/build/bundle/smoke and exact-head Hosted CI. After separately authorized merge verify exact resulting-main CI/package under existing release rules; preserve permanent SHA-256/CRC evidence. Docs-only NOT_RUN never becomes a product PASS or a release receipt. Production activation/deploy has its own authorization and gates.
8. Close a packet only with reconciled inventory, scoped measured verdicts, preserved exceptions, tested readiness, complete evidence and owner decision. Update this roadmap's status pointers when a packet actually closes; update the owning contract/ledger rather than rewriting historical evidence. Return to owner for any next-slice GO.

## 10. Program completion and progress reporting

A pattern is not done merely because its card exists. Track separately: accepted wording, inventoried applicability, verified baseline, readiness of owned implementation and guards, adopted consumers, measured acceptance, unresolved cases and owner closure. For an accepted packet, closure applies only to the documented scope and exceptions. Preserve the status of unreachable or harness-inapplicable cases and explain why.

The [Wave 1 checkpoint](2026-12-13-ui-009-wave-1-closeout.md) records packet outcomes and remaining limits. Later waves repeat the same discipline rather than forcing all consumers into a single migration. Program completion should mean a new authorized feature can be composed from ready accepted patterns, relevant existing consumers are measured or explicitly dispositioned, known exceptions are traceable, and repeat regressions are guarded. This is a proposed end-state criterion, not a claim that current coverage is complete.

Recommended progress measures for future review (no numeric target or current result is asserted here): repeated owner corrections by pattern; unauthorized parallel variants; accepted owner/consumer readiness versus inventory; unresolved active accessibility failures and NOT_RUN scope; repeat regression escapes; matched-fixture first-action clearance and measurable user task friction. Use a consistent source/date and denominator; do not report 2/14 or another single percentage as implementation completion, because P-14 is protected and later families are not yet accepted cards.

## 11. Decision boundary and immediate next action

| Decision | Status |
| --- | --- |
| P-05 and P-01 | Closed under their accepted measured dispositions |
| P-02 | CLOSED for the four measured slices through #685 |
| P-03 | CLOSED after #690 and successful exact-main CI |
| Wave 2 | P-04, P-06, P-07 and P-08 CLOSED in measured scope (4/4). |
| P-14 | PROTECTED |
| Wave 3 | P-09 through P-13 CLOSED in measured scope (5/5). |
| General guards, UI-010 follow-up and NAV-200 | Separate decisions outside this packet |
| Production | HOLD. The package receipt does not authorize deployment or activation. |

Track [#679](https://github.com/emrahozcelik/servora-med/issues/679) independently for the 33 PM observations and V3 target measurements. NAV-200, R37, the four F39/F40 native keyboard exceptions and outstanding device and assistive technology checks remain open. See [section 5](#5-current-handoff-and-unresolved-work) for the evidence limits. Production remains on hold.

## 12. Source and verification record

Primary sources: [UI-STANDARD-001 reviewed proposal](2026-12-03-ui-standard-001.md), [catalog and owner sequence](2026-12-03-opnex-ui-pattern-catalog.md), [accepted decisions](../../DECISIONS.md), [Wave 1 cards](../../DESIGN.md#pattern-catalog), [P-05 closure](2026-12-06-ui-009-p05-packet.md), [P-01 closure](2026-12-08-ui-009-p01-closeout-review.md), [P-02 plan](2026-12-12-ui-009-p02-overlay-focus-plan.md), [overall roadmap](2026-12-09-opnex-roadmap/README.md). Historical figures are tied to these records, not fresh measurements. The present document summarizes accepted history and proposed future work; it preserves original records and does not replace their scope.

The 13 December update reconciles Wave 1. The 14 December updates record P-04, P-06 and P-07 closure, package verification, the P-08 proposal, and P-08 implementation in final review with P2-1/P2-2 closure. The 16 December update records P-08 closure and the four P-09 pilots. #716 merged at `e309382`. The package guard rejected the superseded SHA. [Main CI on the descendant including #718](https://github.com/emrahozcelik/servora-med/actions/runs/49782457365) passed 12/12 at `d23bd42`. This packet is documentation only.
