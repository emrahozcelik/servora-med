# BR5 isolated operational acceptance design

**Historical proposal.** This design records an isolated PR-candidate
exercise for which protected P2-02 remains NOT RUN. The current
[BR5 release order](br5-recovery-roadmap.md#platform-preparation-and-release-order)
uses normal PR acceptance and the official resulting-main release pipeline.
The PR-only lab artifact, signer and receipt described here are outside the
current merge criteria. The protected operations remain subject to the existing
deployment, recovery and activation controls.

## Current dependency

[Production packaging](../production-deployment.md) verifies a clean exact source tree and requires the requested SHA to equal remote `main`. Only a main push can publish the official `release-package` artifact. The historical pre-merge proposal used exact candidate bytes, and previous component runs used a locally assembled fixture. Those runs establish component behavior under their recorded conditions. The old VM identities and synthetic record builders cannot establish a current positive bootstrap or trusted-time chain. See [B1-02](../b1-02-bootstrap-transition.md#7-acceptance-boundaries-and-remaining-gono-go-gates) and [R4 fixture limits](../r4-forward-recovery.md#evidence-and-platform-limits).

## Artifact and authority boundary

| Property | Official production release | Proposed lab acceptance artifact |
| --- | --- | --- |
| Producer | Existing main-push `release-package` job and its exact-main provenance | Separate approved lab workflow and job bound to the repository, PR, head SHA and Git tree. Builder identity and workflow identity are verified independently of the archive. |
| Payload | Existing release archive and sidecar | Content-equivalence candidate package in a distinct lab envelope and namespace. Lab manifest records the payload digest and complete entry inventory, including type, mode, path, size and hash for files. |
| Receipt and admission | Existing production workflow, receipt, reviewed root approvals and exact-host policy | Separate lab schema and trust root. Receipt is scoped to one fixture identity, purpose, approved SHA/tree, producer/run/job and expiry. Lab admission checks all bindings together and verifies provenance before granting execution. |
| Storage and transport | Existing main artifact and approved production operator route | Private lab storage and isolated delivery identity scoped to the approved disposable VM. Candidate artifacts never enter the production transport or receipt namespace. |

The lab receipt binds the full manifest and archive SHA-256, repository and PR head/tree, lockfile hashes and resolved production dependency inventory digest, exact toolchain versions, OS/architecture, build job and producer identities, fixture ID/profile digest and expiry. The lab verifier has a configured trust root and checks authoritative job provenance. A claimed SHA, artifact name, caller-controlled environment variable or self-attested checksum carries no authority. Provenance must remain verifiable after retries without accepting a different tree or rebuilding silently. A new build or receipt starts a separately recorded attempt.

Use a separate lab entrypoint. Proposed lab-only orchestration and authorities live outside the production entrypoints. Keep the existing production packager, helper/controller, admission, root policy, bootstrap and trusted-time contracts intact. Keep lab proof, identities and issuing permissions out of every production trust store. Demonstrate production rejection in detached tests with synthetic inputs and an isolated host profile. A production rollout always gets a newly generated official release on exact main under the existing CI and operator gates.

### P2-01 Independent build review and receipt authority

The trust anchor is a separately reviewed lab policy and a protected workflow and verifier identified by immutable commit or content digest. A PR cannot choose the trusted workflow, verifier or dependencies of those programs. The review must pin external action and runtime digests. Validate the repository identity, event, approved source repository and PR, exact head SHA/tree, protected workflow ref and commit, run ID **and attempt**, builder job and transferred artifact ID/digest against authoritative CI records. Treat executable PR code, scripts, caches and its output as hostile inputs. A fork is accepted only under explicit lab policy with the same restrictions. No PR-controlled job may mint an authoritative receipt.

| Boundary | Inputs and permitted outputs | Authority |
| --- | --- | --- |
| Candidate build | Read-only exact tree, immutable dependency inputs, isolated runner and bounded one-way upload of evidence and candidate bytes | No issuer credentials, deploy or production secret/token, shared writable cache, access to fixture credentials or privileged infrastructure. Build scripts run here. |
| Independent verifier | Fetch the exact run/attempt/job and uploaded artifact through a narrow read-only identity. Verify provenance, entry inventory, content and policy without executing candidate code or reading candidate-selected workflow configuration. | Protected verifier/approval workflow runs reviewed code. It may output only the authenticated verification result and approved fixture/expiry bounds. |
| Receipt issuer and fixture admission | A separate owner/operator approves the exact fixture and verification result. The issuer signs the canonical manifest/artifact, source/run/job, fixture/profile, authorization scope and expiry. The fixture reads trusted roots and revocation state before use. | Keys are held by the independent lab issuer, isolated from builder and verifier jobs. Review key rotation, expiry and revocation, purpose/audience and replay protection. Bind a receipt to the original run attempt and record consumption on the approved fixture. Production keys/roots remain separate. |

Negative acceptance must cover fork or workflow/ref spoofing, a PR-modified workflow/verifier and self-attestation, mutable actions or dependencies, wrong run/attempt/job, poisoned cache or substituted uploaded artifact, signature/receipt replay, wrong fixture/host, expiry and revocation. A rejected input must leave the fixture authority and production transport untouched. Keep reviewer approval and the verifier's independently fetchable evidence in the lab audit record.

### P2-02 Invocation boundary and compatibility gap

The current call graph is the reference. [Operator runner](../../../ops/deploy-production.sh), [host helper](../../../ops/scripts/deploy-production-host.sh), [R4 controller](../../../ops/scripts/deployment-controller.mjs), [attempt schema and timing](../../../ops/scripts/deployment-attempt.mjs), and [R4 runbook](../r4-forward-recovery.md) are the authoritative sources.

```text
Production workflow → deploy-production.sh: verify_source → verify_exact_main_ci
  → verify/build archive → prepare_ssh → attempt-preflight (when required)
  → transfer archive and checksum, or use already sealed forward archive
  → host helper: bootstrap guard → stable lock → second guard
  → deploy_phase → ordinary path or r4_deploy_attempt
  → controller: probe-old → admit → receipts/barrier → migration intent
  → release migration command → recover or abort → schema/state checkpoint
  → browser smoke → postdeploy → post-backup receipt/observation/handoff

Proposed lab coordinator → independent receipt verification → approved fixture boundary
  → ordinary or R4 host path only after the exact validator/authority match is established
```

| Stage | Existing producer or authority | Proposed reuse and remaining acceptance |
| --- | --- | --- |
| Source and CI gate | Runner `verify_source` requires exact remote main; `verify_exact_main_ci` binds an exact green main push and official evidence. | The protected lab builder can bind an exact PR tree but its evidence is in a separate namespace. The unchanged production runner rejects that source/CI. No alternate ref, environment flag, forged receipt or direct-helper shortcut can prove equivalent end-to-end admission. |
| Transport, intake and `attempt-preflight` | Pinned SSH target and deploy identity; host helper runs bootstrap/lock checks and controller `preflight`; `validate_attempt_projection` compares release, tree, artifact, CI evidence, FQDN and old release. | Lab transport can deliver to a disposable fixture only with a reviewed lab receipt. There is no current mapping from that receipt into an authoritative attempt. The real helper/controller cannot rely on the lab wrapper's success claim. |
| Retain/seal/extract, backup and migration | Host helper verifies archive/sidecar and safe entries. Normal deploy validates catalog and invariants. R4 controller uses the reviewed root approval and physical state, seals retained archive and backup receipt, fences, writes migration intent, and runs the actual migrator under the applicable legacy role. | Keep helper/controller and release migration bytes exact. A local fixture may prove these components as previously recorded. Positive end-to-end acceptance requires the same artifact, SHA/tree/catalog, boot/profile/attempt and receipt bindings to be independently accepted. |
| Activation, health, journal and postdeploy | Atomic release pointer, actual systemd service/health, browser smoke, post-backup, write-ahead R4 checkpoints, observation and handoff. Normal rollback is limited to zero migrations and compatible prior release. | Reuse actual systemd/PG17 and reviewed inputs. Require retained release, physical DB/ledger and journal evidence. Observe interruption/restart, postdeploy failure and fail-closed recovery on separate reviewed fixture runs. |
| Forward recovery and pre-migration abort | Helper recovery dispatch invokes controller `inspect` then `recover` or `abort` on the exact attempt. Forward recovery uses sealed bytes. OLD and TARGET are separately proved with the installed guard. | Independent R4 admission, guard/profile and TT-A prerequisites remain necessary. `OLD` abort and `TARGET` forward-fix are different scenarios. Component invocations without genuine admission remain component results. |

**Compatibility blocker.** The existing production runner does not admit PR-candidate provenance. `validateApprovalStructure` and `preflightAttempt` bind the approval's `treeSha`, `artifactSha256`, `ciManifestSha256`, OLD artifact, target catalog and profile. An opaque SHA-256 field can bind bytes without establishing who authorized those bytes. The new lab manifest is therefore no substitute for a reviewed CI/admission record. A positive pre-merge host run is currently **NOT RUN**. The smallest proposed seam for separate review is a fixture-only admission adapter at the independent lab verification and authorization boundary, then reuse of unchanged host phases only if reviewers can demonstrate the real approval format and every exact validator can accept independently issued fixture-specific evidence without altering that format, invoking production credentials or inventing a production attestation. If that condition fails, stop at the component result and return the source-first alternative for an owner decision. No production helper, controller, guard or admission path is changed by this proposal.

## Equivalence and isolated fixture

1. On one reviewed main commit, compare an official build and a lab build of the same tree and Linux/amd64 architecture. Begin with the existing pinned release file inventory, build commands and lockfiles. Compare installed runtime entry manifests after extraction, including migration bytes, release SHA, web build stamp, release/ops entrypoints, embedded version marker policy, hardlinks/symlinks, executable modes and exclusions. Keep wrapper/manifest differences outside that comparison. Investigate every payload difference. Require explicit review for allowed nondeterministic build metadata and store both raw digests and the verifier report. A semantics-only match cannot replace a byte-equivalence claim.
2. Bind independent authorization to a fresh disposable VM with real systemd, PostgreSQL 17.12 and canonical Chrony/NTS TT-A checks. Capture a reviewed fixture identity, guest/boot identity and profile digest, reviewed CLOSED installation and a separate RELEASED issuance, compatible 079/080 guard and profile re-seal, and separate exact attempt authorization. Capture the canonical time result on the active boot and re-evaluate after reboot or time anomalies according to R4. Old records, environment clock overrides, synthesized attestations and historical fixture identities are ineligible. The two foreign-owner contract/profile tests require an authorized root-capable lab fixture.
3. Use a disposable disk, synthetic data and test-only users, keys and nonproduction resource identities. Give the lab no production credentials, network routes, DB access, live object storage or shared writable mounts. Allow only reviewed narrow paths for fetching immutable dependencies/artifacts and approved NTS sources. Review the boundary even if the fixture uses synthetic identities. Keep guest root actions separate from developer and workload identities.
4. Retain checksummed artifact IDs, provenance and sanitized PASS/FAIL/NOT RUN logs with time-proof classification, scope and exact evidence pointers under a reviewed access and retention policy. The lab owner approves the retention and disposal window before provisioning. At expiry or after the final evidence capture, revoke ephemeral credentials and receipts, power off and dispose only the owned VM, disk, temporary state and cached candidate payloads. Keep audit and cleanup receipts without keys, backup bytes, database URLs or sensitive host logs.

## Baseline and candidate sequence

### P2-03 Release identities, independent fixture starts and budgets

| Input | Exact source/package proof | Purpose |
| --- | --- | --- |
| 080 official baseline | `e5548145c75a42e56e0da4c07317e871ce2669ec`, tree `990838139eac01f33e2b57db0e83aade29cd8e4d`. Artifact `16054579686`, verified archive SHA-256 `980922b4192b3f6dd2af8163ca6f75f3d39f68e51f24ece840be40d8b7b954a9`. [Exact main run](https://github.com/emrahozcelik/servora-med/actions/runs/47808589226). | Official artifact retained and checksum checked on 7 December. Establish the separately authorized baseline on a clean 080 fixture. This cannot prove 079→080. |
| 079 immutable OLD | `97ddf88273cdf0b9df4ab3c7b35f989499a65ec3`, tree `95a8a073e269b408d94fed1a83f57853d6d8ff85`. Artifact `15771363848`, verified archive SHA-256 `0d432c2340d06e1e7569f939df56db1ef11ed2f8c5be2d8c6750e2c19dc0cc2d`. [Exact OLD main run](https://github.com/emrahozcelik/servora-med/actions/runs/47198906020). | Retain reviewed exact archive, complete migrations through `079_sale_delivery_attempts_writer`, OLD binary and physical DB/ledger evidence for migration and OLD abort scenarios. |
| 080 candidate | #596 `e37c567c0baba2de523a3fcf486464c02f368845` at this review, tree `af15a9f9c15c79c347506c7336c3e368e452097d`. Freeze the exact updated commit, manifest, digest and reviewed lab CI binding at authorization. Lab package is unavailable. | Target catalog through `080_demo_data_retirement`, confirmation of unmarked legacy `080` and approved scoped ACL evidence. |
| 080 zero-delta hotfix | A separate approved SHA/tree, distinct archive digest, provenance and release pointer, with the same exact full 080 catalog. This set has not been identified or built. | Independent zero-delta deploy on an exact 080 database. The baseline/candidate cannot stand in for the hotfix identity. |

Revalidate retention, run, digest and archive content before any execution. Instantiate a clean fixture or approved clean snapshot for each scenario. Before approving an operation, verify current boot/fixture, separately reviewed CLOSED and RELEASED chain, pinned guard and profile/re-seal, exact physical DB identity, full ordered catalog/checksums, runtime and migration ACL, host lock, and retained OLD/TARGET artifacts and receipt scopes. Snapshot restore or reboot requires reevaluating the new boot/profile, canonical TT-A and exact permission. Keep old receipts for audit. Never reuse them as a fresh grant, renew an expired grant, reset its timers or bypass waits to make a scenario pass. Required R4 admission capacity is at least 3,600 seconds at the actual admission decision, comprising the 1,800-second observation minimum plus 1,800-second transition budget. Preserve original attempt start/abort and per-grant limits, phase order and same-owner journal recovery. Verify fresh permission and trusted time for separate hotfix and authorized interruption/reboot exercises.

After independent design review and separate implementation and fixture authorization, qualify the exact current #596 head. Freeze clean SHA/tree and receipt, verify the lab/official equivalence control and start from the pinned legacy 079 fixture. Use actual helper/controller, systemd services and PostgreSQL transitions. Preserve the 080 catalog, unmarked legacy build, exact ACL, restore fence and existing rollback safety. Re-run on a new approval if head, host identity, approved scope or manifest changes.

| Scenario | Required observation |
| --- | --- |
| 079→080 normal deploy, then 080 zero-delta hotfix | Exact old/new ledger, physical DB identity and legacy ACL, valid pre/post backup integrity, pointer, API readiness, healthy service, no extra migration and exact artifact/SHA association. |
| R4 pre-migration abort | Separate 079 fixture and exact abort-enabled attempt. Interrupt before the first migration; prove OLD ledger/ACL and the unchanged target-pointer guard, then verify permitted OLD recovery using the exact retained archive and receipts. |
| R4 forward recovery | Independently start from 079 and interrupt the exact candidate after 080 is durably applied. Prove TARGET ledger/ACL, receipt and pointer, and use the independently authorized forward-fix. The old 079 binary must be rejected against 080. |
| Interruption or reboot | Re-observe service and pointer, time/admission and allowed recovery according to the specific interruption. Deny stale boot evidence and unsafe rollback. |
| Unauthorized or mismatched fixture | Deny missing CLOSED/RELEASED, bad profile or wrong attempt and unknown time before privileged mutation. Capture denial and unchanged pointer, ledger and ACL. |
| Lab package presented to production intake | Reject the original and renamed envelope, lab receipt presented in production schema, forged or wrong-provenance receipt, stale or foreign SHA/tree, wrong manifest/contents and wrong fixture/host. Keep production guards unchanged and verify no activation or transfer. |
| Lab receipt or payload tampering | Reject missing/expired receipt, wrong issuer, workflow, job, host or profile, changed archive bytes/entry, alternate transport and cross-fixture replay. No fallback to a production identity. |

Record which command and actual release each result covers, plus negative and skipped scenarios. Missing authority, unexplained equivalence delta or missing/corrupt time evidence keeps the affected scenario NOT RUN or FAIL as observed. No synthetic-host result counts toward production qualification.

## Alternative ordering for independent review

A separately authorized source merge followed by exact-main host qualification would use the official package directly. It changes the current pre-merge gate and admits source onto `main` before host behavior is established. The [production dispatch](../../../.github/workflows/deploy-production.yml) can resolve the exact new `main` SHA and ordinary operator and recovery entrypoints also exist. An environment reviewer and a prose HOLD are insufficient proof of an exact-SHA quarantine across these consumers. An enforceable hold has not been demonstrated. Before presenting this alternative for approval, inventory workflow dispatch, local/operator deploy, recovery and retained-artifact intake, and platform activation. Prove by independent negative trials for the target SHA that all routes deny deploy and activation until a separate acceptance decision releases that exact SHA, even if main moves, the archive is renamed or a previously approved receipt is replayed. Define revert/forward-fix ownership and red-state policy. The existing #596 merge HOLD and main-only packaging apply until a separately authorized decision changes that order.
