# BR5 Recovery History

The restart baseline is `1550aa29c2bd9ec29a363efb244f1a6f3e4d87a1` (tree `42c259d05d137d72d8e7be68d22c3c3aea42148f`, migration catalog `078_sale_delivery_attempt_foundation`). The drafts below preserve distinct decisions and evidence. Each result applies to the documented commit and environment. [Restart instruction](https://chatgpt.com/space/page_6b111b7581008191a783168368c5b57a)

## Drafts and evidence identity

| Draft and starting head | Decision and evidence scope |
| --- | --- |
| [#410](https://github.com/emrahozcelik/servora-med/pull/410) · [`62fa2c3`](https://github.com/emrahozcelik/servora-med/commit/62fa2c3b38db41756d5308e0fbdefec3c98bfecc) | BR5-TT-1 records trusted event evidence, separate clock guarantees, failure ordering and a fail-closed public verdict. The independent `pr410-20261107` report and manifest identify the tested head and distinguish focused tests from later maintenance and integration work. The earlier `3e429d6f` 10/10 OT3-A result covers the no-store handler at its own head. |
| [#416](https://github.com/emrahozcelik/servora-med/pull/416) · [`74e8df3`](https://github.com/emrahozcelik/servora-med/commit/74e8df3b01c274189312c13c851e6671c14092c2) | Stacked on the pinned #410 integration candidate `511aec59`. Covers real effective role fencing, protected maintenance objects and a separate operator CAS. The F1–F4 report records Node 64/64 and disposable PG17 63/63 at `3d411f12`. `74e8df3` wires the Node verifier into CI. F5 and production readiness stayed open. |
| [#539](https://github.com/emrahozcelik/servora-med/pull/539) · [`f5b6f0e`](https://github.com/emrahozcelik/servora-med/commit/f5b6f0eeddc05364702c54f1074d8b84912a3fcb) | Scheduler-only port. Under a row lock, the last consumed PostgreSQL DATE is a high-water mark. Older and same-day slots cannot enqueue or replace the pointer. The draft records RED and 35 focused tests in PostgreSQL 17 SCRAM at its original baseline. The refreshed head `6f9fdef3162d2a954b25608d7759bf1f5ee0f932` reproduced RED and reported 35/35 focused PostgreSQL tests plus server/web builds; hosted PR CI 8/8 passed. Normal merge `a154373b3f3f608f4163258d613e2f4d4a0729b6` preserved the reviewed tree; resulting-main CI 9/9 passed on attempt 2, including release-package. [PR CI](https://github.com/emrahozcelik/servora-med/actions/runs/47126649886) · [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/47133693198) · [Unrelated M1 timeout follow-up #602](https://github.com/emrahozcelik/servora-med/issues/602). |
| [#540](https://github.com/emrahozcelik/servora-med/pull/540) · [`e9b4040`](https://github.com/emrahozcelik/servora-med/commit/e9b404073418cdd3c792c1a2ab47cf8332375b2f) | Port of persistent trusted generation, verification and heartbeat evidence. The draft reports 175 operator-alerting passes and 560 focused passes with four skipped at its historical catalog. Restore-point integrity and transactional audit remain independent of trusted timestamp availability. OT3-C/D keep the public positive verdict blocked. |

## #410 historical Local CI

The 8 November 2026 Local CI retry recorded **27/27 required checks PASS** for `62fa2c3b38db41756d5308e0fbdefec3c98bfecc`, tree `202e4c5fa124c1e901179c878b1d437be17d25e1`. The Colima Linux amd64 run used PostgreSQL 17.11. It recorded 4,427 server passes, 8 skipped, zero failures, and 2,724 web passes. The historical 061→062 PostgreSQL fixture, schema ledger, Playwright availability and Linux host checks passed. The run recorded evidence verification and cleanup PASS. The first attempt stopped on a GitHub download 503. Hosted CI was not run for this historical closeout.

The restart review rehashed 70 original CI bundle files and 28 operation evidence files against their archived manifests. The original `manifest.json` SHA-256 is `cda9d0225a627f4e99c57f648c2fcf169a5c6fb50255247edeb8a909eb7f01a3`. Codex reported rehashing the archived bytes; this is historical local evidence, not a fresh hosted CI run or independent remeasurement by the document reviewer. The docs-only PR does not itself execute the historical tests or validate the archive hashes. Current-main qualification, OT3-C/D, physical 26-hour freshness, real R2 restore and production activation each require their own acceptance evidence.

## Migration collisions

| Historical proposal | Current catalog at the restart baseline |
| --- | --- |
| #410 `061_backup_worker_trusted_time_evidence` | `061_weekly_report_removal` |
| #410 `062_backup_health_maintenance` | `062_follow_up_cycle_end_reason` |
| #540 `077_backup_worker_trusted_time_evidence` | `077_change_request_acknowledged_only` |

Treat those historical catalogs as part of their exact release evidence. Preserve applied identities and ledgers. BR5-R0 and BR5-R1 carry no migration. A later schema proposal requires separate authorization and fresh exact-release upgrade and restore fixtures. [Current catalog](https://github.com/emrahozcelik/servora-med/tree/1550aa29c2bd9ec29a363efb244f1a6f3e4d87a1/server/src/db/migrations)

## Retained evidence

Archive names and manifest paths below are handles for the local evidence inventory. Raw logs, fixture attachments, private credentials and customer data stay in their authorized storage. A manifest match establishes byte fidelity for the named entries. New releases require fresh qualification evidence.

| Evidence | Archive and manifest |
| --- | --- |
| BR5 / BR5-TT-1 design, implementation and original logs | `Servora-Med-BR5-20261104`, `Servora-Med-BR5-TT-1-20261104` and `Servora-Med-BR5-TT1-Implementation-20261104`, each `EVIDENCE_MANIFEST.sha256`. The implementation package's `harness/br5-red-baseline.mjs` differs from the manifest. Keep both artifact and manifest pending provenance reconciliation. |
| TwoClock, failure ordering and continuity under WPvivid | `Servora-Med-BR5-TT1-TwoClock-20261105`, `Servora-Med-BR5-TT1-Linux-FailureOrdering-20261105` and `Servora-Med-BR5-TT1-Continuity-WPvivid-20261105`, each `EVIDENCE_MANIFEST.sha256`. |
| OT1/OT2/OT3, clock sampling and Format-2/3 | The `Operational-Time`, `OT2-Verification`, `OT3-Minimum-Design`, `SamplingBound` and `Format3-Design` packages under `Servora-Med-BR5-TT1-*`. The Format3 package includes `FORMAT2_FORMAT3_COMPATIBILITY.md` and preserves design evidence. |
| #410 exact-head, maintenance and stack integration | `Servora-Med-evidence/pr410-20261107`, `pr410-maintenance-20261108`, `pr410-main-integration-20261108` and `pr410-closure-20261108`, each `manifest/SHA256SUMS`. The November 6 scheduler-rollback, scheduled-health and final-fix packages each have `SHA256SUMS`. |
| #410 exact-head 27/27 Local CI | `Servora-Med-evidence/pr410-local-ci/62fa2c3b38db41756d5308e0fbdefec3c98bfecc/manifest.json` and `pr410-local-ci-ops-20261108/FINAL_REPORT.md`, `manifest/CI_BUNDLE_SHA256SUMS` and `manifest/OPS_SHA256SUMS`. |
| #416 F1–F6 and protected-role review | `Servora-Med-evidence/pr416-security-20261108` and `pr416-f1f4-regression-20261108`, each `SHA256SUMS`. The historical F6 result concerns role attributes. Any current membership or `SET ROLE` path still needs verification. |
| Regresyon 12, BR7 and R4 | Original Regresyon 12 attachment identity and complete coverage remain unresolved. R4 references exist in `Servora-Med-Local-Records-20261117` and `Servora-Med-Backups/review-evidence`. Exact BR7/R4 original attachment coverage remains open. The [BR7 CLI](br7-restore-cli.md) and [R4 runbook](../r4-forward-recovery.md) define the current operations contracts. |

Keep the ENG-PRE evidence retirement hold and retain historic source releases. For the next gated sequencing and #416/#596 reconciliation, see the [BR5 recovery roadmap](br5-recovery-roadmap.md).
