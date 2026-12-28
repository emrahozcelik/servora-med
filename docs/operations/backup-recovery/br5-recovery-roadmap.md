# BR5 Recovery Roadmap

Use the [historical evidence inventory](br5-recovery-history.md) to bind claims to their exact release. The BR5-R0–R7 slices describe the restart of BR5 within the existing [Backup & Recovery program](README.md). A slice's GO applies to the named scope. Production cutover is HOLD.

## Restart slices

| Slice | Scope | Dependencies | Decision |
| --- | --- | --- | --- |
| BR5-R0 | Historical evidence, migration reconciliation and this roadmap | Historical main/078 catalog and archived PR/evidence identities | **COMPLETED — documentation merged.** [#601](https://github.com/emrahozcelik/servora-med/pull/601) |
| BR5-R1 | Scheduler high-water mark and PostgreSQL DATE normalization | Current main RED, PostgreSQL 17 GREEN, server/web builds and exact-head hosted CI | **COMPLETED — merged `a154373b`; resulting-main CI 9/9 on attempt 2.** [#539](https://github.com/emrahozcelik/servora-med/pull/539) · [CI](https://github.com/emrahozcelik/servora-med/actions/runs/47133693198) · [M1 follow-up #602](https://github.com/emrahozcelik/servora-med/issues/602) |
| BR5-R2 | BR5 maintenance role fence and module-specific ACL contract | Platform rollout gates below, #416 effective role/ACL and operator CAS evidence, custody for the trusted owner | **HOLD — implementation awaits platform acceptance.** |
| BR5-R3-A | Evidence/ledger schema design, #540 reconciliation, Format-2/3 compatibility and verification-tool/test design | Current main and exact-release evidence; identify BR5-R2-dependent assumptions explicitly | **GO — documentation and design only.** No SQL, numbered migration, runtime or tool implementation. |
| BR5-R3-B | Persisted evidence, protected producer and immutable writer/owner boundaries | R3-A design acceptance, BR5-R2 acceptance, separately approved schema/ACL implementation and exact-release upgrade/restore fixtures | **HOLD — implementation, migration and writer grants.** |
| BR5-R3-C | Qualified trusted time and authoritative positive BR5 health | R3-B acceptance, independent OT3-C numeric clock and OT3-D producer provenance acceptance; no fallback or bypass | **HOLD — positive health implementation/activation.** |
| BR5-R4 | Yol A operational reliability and isolated BR7/R4 readiness | BR5-R1, applicable BR5-R2/R3 contracts, exact release/ledger/ACL fixtures, mixed-version drain and independent host rehearsal | **HOLD — operational qualification and host changes.** |
| BR5-R5 | Hybrid host monitoring plus independent external supervision; [target architecture and research questions](br5-external-alert-research.md) | Research in parallel with R3-A and #596. Monitor/receiver identity and data-minimization design independent of DB roles; consuming authoritative positive BR5 health requires BR5-R2 and R3-B/C acceptance, applicable R4 qualification and separate implementation/rollout approval. | **GO — documentation, research and test design. HOLD — monitor code, external resources, rollout and switch.** |
| BR5-R6 | Real R2 `FULL_DATA` restore acceptance on disposable infrastructure | BR5-R4 isolated restore readiness, exact reviewed release, separate approval and isolated R2 resources | **HOLD — real R2 resources and execution.** |
| BR5-R7 | Production cutover and legacy retirement | BR5-R2/R3 security and health qualification, BR5-R4 host evidence, BR5-R5 alert acceptance, BR5-R6 real R2 evidence, G0–G10 and explicit operator authorization | **HOLD — production, activation and retirement.** |

## Work order and scope boundaries

1. R0 documentation merged in #601. R1 is completed; the unrelated M1 timeout is tracked in [#602](https://github.com/emrahozcelik/servora-med/issues/602).
2. Parallel tracks after R0: platform #596 rollout design and sequencing; R3-A evidence design; R5 external alert research; #602 CI reliability investigation in its own PR. Keep each in its own worktree/branch and avoid simultaneous edits to shared files. R3-A and R5 deliver Markdown and test specifications only; neither creates migrations, production credentials, services or monitor code.
3. BR5-R2 implementation requires accepted platform gates and separate authorization. R3-B requires accepted BR5-R2 boundaries and R3-A design. R3-C requires R3-B plus accepted OT3-C/D; no positive health before all required gates. R4 operational qualification, R5 implementation/rollout, R6 real R2 and R7 production remain separately authorized HOLD. Do not equate BR5-R2 (work slice) with Cloudflare R2 (storage service), or BR5-R4 with the existing R4 recovery controller.

### R3 separation and non-negotiable invariants

R3-A may inventory historical #540 evidence shapes, propose logical schema/ledger and constraints, enumerate Format-2/3 compatibility, specify deterministic validation tools and synthetic test vectors, and draft exact-release upgrade/restore matrices without choosing final physical owner/grants or assigning a migration number. Mark unresolved BR5-R2 assumptions as blockers, not guarantees. Historical evidence cannot be retroactively fabricated. R3-B implements actual persistence, constrained writer identity, immutable first-write provenance, least privilege, mixed-version denial, and BR7 restore ACL only after BR5-R2 acceptance; integrity SUCCESS remains independent of unavailable time evidence. R3-C qualifies the 26-hour bound and positive verdict; unknown/failed/stale evidence must never be upgraded by monitor, UTC fallback, manual backup, heartbeat or environment bypass. Yol A operational reliability is not proof of a physical SI-time guarantee. The 26-hour boundary and existing RPO/RTO contracts remain unchanged.

## Sequencing and acceptance

| Gate | Required evidence and status |
| --- | --- |
| BR5-R1 scheduler | RED against current main, then GREEN in real PostgreSQL 17 for older day, same day across timezone policy change and next day. Independently check concurrent enqueue, persisted run pointer, audit rollback, server/web builds and exact-head hosted CI. No numbered migration or UI work. |
| Yol A operational reliability | Demonstrate current backup path continuity, verifiable local/offsite integrity, failure ordering and restore rehearsal. Observe the approved monitor across restart, clock discontinuity and failed scheduled backup. Track backup execution, restore integrity and public freshness as independent outcomes. |
| Physical 26-hour bound | Establish an upper bound from trusted generation to observation against the 26-hour limit. Require qualified source clock rate, elapsed-time behavior, anchor/leap/error budgets and the decision tail. Local calendar date, successful copy and an HTTP heartbeat are insufficient evidence. |
| OT3-C | Independently qualify the numeric clock, anchor and error profile, including discontinuities and expiry. Keep public positive BR5 admission blocked until accepted evidence exists. |
| OT3-D and immutable producer | Verify release-bound generation provenance, constrained writer privileges and immutability after first write. Prove verified-copy integrity independently and handle unavailable source evidence explicitly. Include direct/indirect authority, legacy writers and mixed-version denial. |
| Maintenance | Require protected objects and functions, least privilege, audited operator CAS, deterministic fail-closed state and exact role preflight. Prove ingress/HTTP/DB drain and verify catalog and hold state before reopening traffic. |
| BR7 and R4 | Restore each exact release under its own ledger and role contract, preserving legacy and explicitly marked release handling. Verify the physical target and its effective ACL before `READY_FOR_CUTOVER`. A marked READY target retains its runtime and migrator fence until separately authorized cutover. Independently verify runtime/migrator split and old/new identity, durable fencing, interruption and resume on the applicable host path. [BR7](br7-restore-cli.md) · [R4](../r4-forward-recovery.md) |
| External alert | Follow [R5 research and acceptance matrix](br5-external-alert-research.md): preserve five backend states, provider identity, transport failures, separate liveness and backup results, no independent backup-age calculation after BR5-R3-C acceptance (until then the existing verified-runs age threshold stays), and delivery/recovery across host and monitor failures. [Host observability](host-backup-observability.md) |
| Real R2 acceptance | Use the exact reviewed release, disposable external resources, real upload/readback, streamed checksum, decrypt and `FULL_DATA` restore. This gate is HOLD. [Real R2 DR acceptance](real-r2-dr-acceptance.md) |
| Production | Require G0–G10 evidence and separate activation approval. Preserve legacy operation and evidence through the overlap window. Production migration, deployment, restore, BR5 activation, real R2 resources and legacy retirement are HOLD. [Production cutover runbook](production-cutover-runbook.md) |

## BR5 maintenance and platform access

[#416](https://github.com/emrahozcelik/servora-med/pull/416) provides historical BR5-specific maintenance verifier evidence. BR5 needs a separately approved object policy for its protected tables, routines, triggers, and operator CAS. The platform review closed all six technical P2 findings at `b61510f2c3da2a14571282a69c0fb0a112225d87`. The exact review head passed 12/12 mandatory PostgreSQL acceptance tests and 9/9 hosted jobs. The unmarked 078, marked V1/078 and marked V2/079 restore contracts and the 079 index drift checks have evidence at that head. [#596](https://github.com/emrahozcelik/servora-med/pull/596) · [PostgreSQL acceptance](https://github.com/emrahozcelik/servora-med/actions/runs/47390042966/job/145240637880) · [Hosted CI](https://github.com/emrahozcelik/servora-med/actions/runs/47390042966)

- **F1–F4 and effective ACL.** Test PostgreSQL membership and `SET ROLE` paths, even without inheritance. Verify owners and role attributes, table/column grants and `TRUNCATE`, function ownership and effective `EXECUTE`, exact definer function definitions and fixed search path, and the complete enabled trigger inventory. Permit the intended extension routines under an explicit contract. Apply the same attestation before release and after exact-release BR7 sealing.
- **Separate operator CAS and F5.** Use a distinct operator group for the audited transition and verify each operator login's memberships. Deny direct maintenance DML to operator and runtime and deny runtime CAS execution. Bind post-CAS catalog attestation to the audit receipt. Trusted owners and migrators retain DDL authority. Custody, auditing and separate migration identity must cover that residual; table triggers cannot constrain the trusted owner.
- **R4 and mixed-version drain.** Preserve exact old/new release identity. Account for every ingress route, old process and in-flight HTTP/DB operation before advancing. Pin the physical target and deployment invocation. Before rollback, verify the old runtime can operate with the actual ledger and ACL after failure. Keep ambiguous outcomes fenced.

### Platform preparation and release order

**Preparation is merged. Rollout and activation remain HOLD pending separate approval.** The historical
[`b61510f2` build](https://github.com/emrahozcelik/servora-med/blob/b61510f2c3da2a14571282a69c0fb0a112225d87/server/scripts/copy-migrations.mjs)
always emitted a V2 marker and attempted to enforce the platform gate on the legacy host.
Preparation artifacts now omit the marker, including in a reused build directory.

1. **#606 is complete.** Its merge `8d7392cc` establishes the 080 baseline with
   the zero-demo precondition and unchanged historical audit records.
   [#606](https://github.com/emrahozcelik/servora-med/pull/606) · [Resulting-main CI and release packaging](https://github.com/emrahozcelik/servora-med/actions/runs/47425721278).
   The 079/080-compatible installed R4 guard and resealed host profile remain a
   separate prerequisite for an eventual 080 production rollout.
2. **Preparation is merged.** #596 carries the reviewed
   V1/078, V2/079, V3/080 and V4/081 [role and object contracts](../platform-db-access.md#accounts-and-release-contract).
   After independent review and owner approval it was merged at
   `a4fa737594bfe88095fc351ac62f0f6b033f4fbc` from exact head `20ff993`.
   [Exact-head CI](https://github.com/emrahozcelik/servora-med/actions/runs/48304002468)
   passed 9/9 applicable jobs with the mandatory PostgreSQL 17 platform suite at
   19/19 and zero skips. [Resulting-main CI](https://github.com/emrahozcelik/servora-med/actions/runs/48312154356)
   passed 10/10, including release packaging and the platform suite at 19/19.
   The release build carries no activation marker, and the API, migration and
   schema-check entry points refuse a marked release. A later numbered migration
   needs the next reviewed platform contract in the same change; the catalog
   guard in `server/tests/platform-access-catalog.test.ts` enforces this. The
   [PR-only lab design](br5-isolated-acceptance-design.md) is historical.
   Keep the historical helper and controller pins in place. Complete the
   protected deploy, hotfix, backup/restore, pre-migration abort,
   forward-recovery, authorized rollback, reboot and reseal rehearsal on the
   integrated official release in isolation after ENG acceptance. Production
   deployment and activation require a separate decision.
3. **Accept activation as its own release and change.** Bind the immutable activation marker and release manifest to the artifact digest, protected host profile, physical cluster and database identity, exact ledger, reviewed ACL and durable activation state. Keep that state outside application control. Treat a partial or unknown transition as fenced and require an authorized, identity-bound resume. Enforce the fence at both host admission and database access. Remove obsolete login access and select only accepted release identities so an old binary cannot bypass the fence. An absent marker or environment flag cannot clear the active or pending state. Prove refusal by the pinned legacy helper for a marked release, refusal by an unmarked release or missing activation evidence on an active database, and safe denial during interrupted and incompatible rollback. Reopen traffic only after exact independent host and restore acceptance and explicit operator approval. Marked BR7 READY retains its fence and requires a separate cutover decision.

### Provisioning acceptance before preparation merge

The historical [provisioning path](https://github.com/emrahozcelik/servora-med/blob/b61510f2c3da2a14571282a69c0fb0a112225d87/server/src/db/platform-access.ts#L167)
passed plaintext through binds and DDL. The preparation CLI verifies
pre-provisioned role attributes and memberships and refuses password input.
The [separate SCRAM channel](../platform-db-access.md#provisioning-and-verification)
requires synthetic PostgreSQL 17 authentication, failed and concurrent
provisioning, and negative plaintext log evidence with statement and error
logging enabled. Treat verifiers as sensitive and omit them from evidence.

**Approval boundary.** This section proposes the order and acceptance criteria. Platform activation, real host installation, R4 cutover, BR5-R2 implementation, ENG-A2.1 SQL and history writer, ENG-A2.2, ENG-B.1 and Production remain HOLD. ENG-A2.1 requires its own authorization after exact-main evidence. Choose any future ENG migration number from that accepted catalog. The merged platform verifier rejects user triggers and routines other than the reviewed pgcrypto set, so ENG-A2.1's guard functions and constraint triggers need a reviewed platform contract revision in the same change.

### Relations added after Platform V1 (078)

Platform V1's verifier lists its relations explicitly, so a table added by a later migration is outside its runtime/migrator ACL inventory until it is listed. Each row below is a follow-up requirement for the #596 platform owner and the BR5-R2/BR7 role contracts. It does not authorize grants, a migration or a host change.

| Migration | Relation | Runtime needs | Follow-up requirement | Current evidence |
| --- | --- | --- | --- | --- |
| `081_user_avatars` (PEOPLE-001, [#643](https://github.com/emrahozcelik/servora-med/pull/643)) | `user_avatars` (`BYTEA` ≤ 204 800 bytes, `FOREIGN KEY (organization_id, user_id) → users ON DELETE CASCADE`); widened `audit_events_event_type_check` (`USER_AVATAR_SET`, `USER_AVATAR_REMOVED`) | `SELECT`, `INSERT`, `UPDATE` (upsert `ON CONFLICT DO UPDATE`), `DELETE` (removal and offboarding); `INSERT` on `audit_events` | V4 uses the NOLOGIN schema owner and grants runtime avatar CRUD. The migrator uses SET-only owner membership. BR7 verifies the exact fenced inventory before `READY_FOR_CUTOVER`. Activation remains separate. | The PG17 platform acceptance covers split-role upsert, removal, offboarding, cascade, audit writes, runtime DDL and `TRUNCATE` denial, and fenced BR7 restore with exact avatar bytes (`server/tests/platform-db-access-postgres.test.ts`). |
