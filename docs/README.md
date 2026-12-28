# Documentation navigation and authority

This index helps readers find the owning document. It does not create another
source of product policy. [AGENTS.md §15](../AGENTS.md#15-document-authority-and-reading-map)
defines authority, accepted amendments, and how to report policy/code drift.

## Current owners

| Need | Read |
| --- | --- |
| Engineering discipline and repository discovery | [AGENTS.md](../AGENTS.md) |
| Accepted product and architecture decisions | [DECISIONS.md](../DECISIONS.md) |
| OPNEX product constitution and delivery | [1 · Product constitution](product/opnex-constitution.md) · [2 · PHIL register](product/opnex-principles.md) · [3 · Agent instructions and roadmap](product/opnex-agent-guide.md) · [PROD-002](../DECISIONS.md#prod-002--opnex-product-constitution) |
| OPNEX application principles and UI review | [Product principles](../PRODUCT.md#opnex-genel-uygulama-ilkeleri) · [Interaction rules](../DESIGN.md#decisions-and-user-effort) · [UI-009 review](backlog/2026-12-12-ui-009-standardization-roadmap.md#review-user-effort-in-the-same-four-pr-fields) |
| Product scope and workflows | [PRODUCT_REQUIREMENTS.md](../PRODUCT_REQUIREMENTS.md) |
| Product name and long-term vision | DECISIONS.md PROD-001 and the [OPNEX vision reference](product/opnex-vision.md) (strategy context, not scope) |
| OPNEX product, architecture and research reference | [Knowledge base](research/README.md) (non-authoritative; research and navigation only) |
| UI, UX, and accessibility | [DESIGN.md](../DESIGN.md), [PRODUCT.md](../PRODUCT.md), and DECISIONS.md UI-001 |
| Default visual inspection method for all agents | [Rendered UI evidence workflow](ui/visual-review-workflow.md), DECISIONS.md UI-003 |
| Connected Workflows / RESCUE / UI-FEEDBACK UI/UX | [Required feature UI acceptance gate](features/connected-workflows-ui-acceptance.md), DESIGN.md and applicable accepted decisions; [manager recovery MF-01–MF-14](backlog/2026-11-28-rescue-003b/09-manager-recovery-form-ui-spec.md) as reconciled by subsequent accepted amendments |
| Architecture and module boundaries | [Architecture baseline](../SERVORA_MED_ARCHITECTURE_PLAN.md), with accepted decision amendments |
| Data model and API contracts | [Schema baseline](../SERVORA_MED_SCHEMA_DRAFT.md), [API baseline](../SERVORA_MED_API_DRAFT.md), with accepted decision/feature amendments |
| Delivery order and recorded acceptance | [MVP slice ledger](../SERVORA_MED_MVP_SLICES.md); completed checkpoints are historical |
| Visit-origin Sale, lifecycle, and quantity amendments | [Visit-to-Sale](features/visit-to-sale/README.md), [integer quantity policy](features/visit-to-sale/integer-quantity-policy.md), and [write/UI contract](features/visit-to-sale/write-ui-integration.md) |
| Standalone sale, joint visit+sale approval and sale-driven delivery | [SALE-002 accepted contract](features/visit-to-sale/sale-002-contract.md); S1–S3 merged (#492, #493, #494: S1 schema and standalone/retro sale, S2 coordinated pair lifecycle with migration 072 for R9, S3 sale-approval delivery); S4 in progress |
| Staff attribution, visit-to-sale reporting and optional lateness explanations | [Reporting contract](features/reporting/README.md), REPORT-001 as amended by REPORT-002; assignee-at-completion Staff metrics implemented, optional lateness context pending |
| Duplicate customer detection/review, persistent decisions and the PR3 register workbench | [CRM Slice 4A owning package](features/crm-duplicate-review/README.md) |
| Staff/user profile photo (avatar) | [Feature contract](features/staff-avatar.md) and DECISIONS.md PEOPLE-001; accepted 2026-12-08; slices B–D (backend with migration 081, web, offboarding deletion and restore check) and messaging list avatars in PR #643 |
| Platform-wide unsaved-changes guard (data-router shell, shared leave confirmation) | [UI-GUARD-001 feature contract](features/ui-guard-001/README.md); owner-accepted 2026-12-15; phases 1–6 merged (#711, #714, #715) and deployed (`9a1f3c3`, 2026-12-16); phase 5 real-build follow-up (calendar, backup, visit sale, follow-up) in review |
| Admin removal of an incorrect Weekly Report and reuse of its Staff/week | [Feature contract](features/weekly-report-removal.md) and DECISIONS.md 2026-11-07 record |
| Weekly Report Monday–Saturday period, Monday deadline, three-section form and create-screen behaviour | [Feature contract](features/weekly-report-workweek.md) and DECISIONS.md WR-WEEK |
| Assignment acceptance window, decline/release and delivery rescue | [Feature contract](features/assignment-acceptance-sla.md), DECISIONS.md JOB-010; releases 1, 2a, 2b shipped, 2c activated 2026-11-21 ([activation record](operations/2026-11-21-job010-assignment-window-activation.md)) |
| Revision correction deadline and authorized deadline extension | [Feature contract](features/overdue-correction-deadline-and-extension.md), DECISIONS.md OVR-5 and the OVR-2 invalidation addendum (2026-11-20, §10); accepted; OVR-5a (PR #473) and OVR-5b (PR #474) shipped, in production since 2026-11-21 |
| Lateness notifications: quiet hours, start reminder, management alerts | [Feature contract](features/lateness-notifications-quiet-hours.md), DECISIONS.md OVR-6; shipped in PR #477, active in production since 2026-11-22 ([activation record](operations/2026-11-22-ovr6-lateness-alerts-activation.md)) |
| Lateness reports: Staff report section, organization card, incident list | [Feature contract](features/reporting/lateness-reports.md), DECISIONS.md OVR-7; accepted, implemented in PR #480 (read-only, no migration) |
| Intervention operations report (RESCUE-006) | [V1 contract](features/intervention-operations-report.md) and [JOB-018](../DECISIONS.md#job-018--intervention-operations-report-rescue-006a); 006/A read API, 006/B owns the UI |
| Managed demo data retirement (DEMO-RETIRE) | `DECISIONS.md` DATA-001; research, resolved decisions and slice B dependency inventory in [docs/backlog/2026-12-03-demo-retire/](backlog/2026-12-03-demo-retire/README.md); slice A/B UI evidence in [evidence/demo-retire-a](evidence/demo-retire-a/README.md) and [evidence/demo-retire-b](evidence/demo-retire-b/README.md); schema retired by migration `080_demo_data_retirement`; A+B [closeout record](backlog/2026-12-03-demo-retire/closeout.md) with open release prerequisites |
| Installation modules and Messaging on/off | [Operator module pilot](features/operator-module-pilot.md) (MOD-002, MOD-003 registry widening) and the [Messaging module contract](features/messaging-module-registry.md) (MOD-004); research in [docs/backlog/2026-11-26-messaging-module-registry/](backlog/2026-11-26-messaging-module-registry/README.md) |
| Installation profiles and module dependencies | [MOD-012](../DECISIONS.md#mod-012--installation-profiles-and-module-dependencies) and [area matrix, roadmap, T01–T10 and agent instructions](features/mod-012-installation-profiles.md). Accepted direction, implementation pending. |
| Local setup | [README](../README.md#configure-the-development-database) and [isolated test environment](operations/local-test-environment.md) |
| Deploy and CI recovery | [Production deployment](operations/production-deployment.md), [local CI recovery](operations/local-ci-resource-recovery.md), [local CI caches](operations/local-ci-caches.md), and [local CI source](../ops/local-ci/) |
| Bootstrap management fence | [B1-01 persistent bootstrap fence, entrypoint inventory and first-activation protocol](operations/b1-01-persistent-bootstrap-fence.md) — source implementation; production NO-GO |
| Bootstrap deployment-account quarantine | [B1-02 fixed sudo delegation quarantine](operations/b1-02-delegation-quarantine.md) — source component; closes only the four observed sudo policies, not all bootstrap prerequisites |
| Bootstrap installation and release | [B1-02 CLOSED installation / separate RELEASED issuance](operations/b1-02-bootstrap-transition.md) — root-only source producer; production NO-GO and independent host acceptance remain |
| Installed-OLD plan versus execution authority | [B1-03 cutover attestation](operations/b1-03-cutover-attestation.md) — future unused OPS-R4-002 path; no renewal of legacy grants, no production authority |
| Restore, offsite DR, and forward recovery | [Backup/recovery](operations/backup-recovery/README.md), [backup/restore](operations/backup-restore.md), [R4](operations/r4-forward-recovery.md), [OPS-R4-002 67d3318 recovery](operations/ops-r4-002-67d3318-installed-old-recovery.md), [OPS-R4-003 historical disposition](operations/ops-r4-003-historical-recovery-disposition.md), [forward-only releases](operations/forward-only-release.md), [separate failure recovery](operations/forward-only-failure-recovery.md), and [post-recovery release continuity](operations/forward-only-release-continuity.md) |
| Pilot and staging | [macOS pilot](operations/local-macos-cloudflare-tunnel.md) and [staging contract](operations/staging-contract.md) |
| End-user guidance | [Turkish user manual](user-manual/servora-med-user-manual.md) and [DOC-001–005 learning, contextual help and capture plan](features/in-app-learning-and-help.md). Implementation pending. |

Baseline documents can retain valid contracts alongside old coverage/status
statements. A filename containing `DRAFT`, `PLAN`, or a date does not by itself
establish approval, obsolescence, or supersession. Read explicit accepted
amendments; do not rewrite business policy to match an observed implementation.
The executable schema comes from the exact release's migration catalog and SQL,
not from a copied table or migration count in a design document.

## Historical records and archives

These records stay at their existing paths so references remain stable:

- [August 2026 infrastructure research](operations/2026-08-10-servora-med-local-cloudflare-tunnel-vps-research.md)
  is archived in place. Its VPS deferral and provider observations describe that date.
- [Phase U package](../PHASE-U-README.md) and the [Ant/Phase T implementation plan](ui/SERVORA-IMPLEMENTATION-PLAN.md)
  preserve completed checkpoints, original commands, and deferred proposals.
- [Dated production records](operations/) are evidence of their named releases,
  not proof of the current live host state or permission to repeat a cutover.
- [Archived inputs](archive/inputs/) preserve pre-consolidation material.

The 44 original [Superpowers plans](superpowers/plans/) preserve implementation-era
task lists. Their command blocks, tool suggestions, sub-agent instructions, and
old test results do not authorize a new task. The 32 [Superpowers specs](superpowers/specs/)
include accepted contract references and documents with unresolved approval/status
metadata. They must not be deleted or all declared obsolete as one group.

## Evidence and unresolved work

Preserve [acceptance evidence](evidence/), [UI screenshots](ui/screenshots/),
[restore records](operations/restore-rehearsals/), and the recovery contracts above.
[Backlog](backlog/) entries require their own accepted scope before implementation.
An old successful CI result belongs to its recorded SHA/tree.

**Roadmap:** the owner-accepted [OPNEX roadmap and decision log (2026-12-09)](backlog/2026-12-09-opnex-roadmap/README.md)
sets the delivery order and exit criteria and is the canonical decision log.
It starts no slice by itself; each implementation slice needs its own GO.

**UI/UX standardization:** the [UI-009 program roadmap](backlog/2026-12-12-ui-009-standardization-roadmap.md) summarizes the objective, delivery history, current status and all 14 pattern families. Accepted rules remain in DESIGN.md and DECISIONS.md; see the [P-02 closeout](backlog/2026-12-12-ui-009-p02-overlay-focus-plan.md#owner-closeout--13-december-2026) (with the historical [P-02.2 drawer baseline](backlog/2026-12-12-ui-009-p02-2-drawer-baseline.md)) and the [2026-12-17 consolidation audit and roadmap](backlog/2026-12-17-ui-009-consolidation-roadmap.md) for post-P-06.5 measurements, SSoT repairs, owner decision proposals (K-1..K-5) and the sequential follow-up plan. Implementation requires separate owner approval.

**People, sign-in and avatars:** `DECISIONS.md` PEOPLE-002 and the [people, login and avatar roadmap (2026-12-16)](backlog/2026-12-16-people-login-avatar-roadmap.md) set slices PL-01 → PL-05 and their acceptance tests. Each slice needs its own PR and Hosted CI; the record authorizes no data erasure or production change.

**Connected Workflows:** the [29 Nov handoff](backlog/2026-11-29-connected-workflows-handoff.md)
and [historical session record](backlog/2026-11-29-connected-workflows-claude-sessions.md)
are navigation/provenance only. The [original #522 planning draft](https://github.com/emrahozcelik/servora-med/tree/e882e0ba6fca0d3f900fd7ca9707786ddaa89e1a/docs/backlog/2026-11-26-connected-workflows)
contains unresolved proposals and superseded descriptions; do not merge or apply it
wholesale. Reconcile outstanding scope against the current owners and obtain
explicit acceptance before implementation. The accepted [UI gate](features/connected-workflows-ui-acceptance.md)
and current main, not historical mockups or agent instructions, govern new slices.

The [2026-11-05 visual improvement review](ui/reviews/2026-11-05-visual-improvements.md)
prioritizes proposed UI slices and records corrections to the initial review.
Its [preserved captures](evidence/visual-review-20261105/README.md) are synthetic
layout evidence with documented fixture limitations, not implementation approval
or complete application acceptance.

The approved A–E work from that review is tracked in the
[visual implementation record](ui/reviews/2026-11-05-visual-improvements-implementation.md)
with [new before/after evidence](evidence/visual-improvements-implementation-20261105/README.md).

The [job creation visual review](ui/reviews/2026-11-05-job-create.md) extends that
review to the three new-job forms and their menu. Its
[browser evidence](evidence/job-create-review-20261105/README.md) includes populated
mobile overflow findings. The approved presentation changes and their current
verification status are recorded in the
[implementation follow-up](ui/reviews/2026-11-05-job-create-implementation.md),
with [final evidence](evidence/job-create-implementation-20261105/README.md).

The [2026-10-17 reconciliation report](evidence/documentation-reconciliation-20261017/README.md)
and its [machine-readable inventory](evidence/documentation-reconciliation-20261017/inventory.json)
record classifications, references, static findings, review limits, and follow-up
candidates. They are audit observations, not another authority register or deletion
approval. No existing Markdown path was moved or deleted in that reconciliation.
