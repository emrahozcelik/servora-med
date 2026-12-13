# OPS-R4-002 root-only atomic profile re-seal

**Status:** bootstrap/review tool. It is **not** a production release component.
`ops/deploy-production.sh` explicitly excludes this directory from the release
artifact. The reviewed bytes must be transferred and hash-pinned separately
during bootstrap. Never add this tool to deploy sudoers.

The separate `attest-installed-old-cutover-67d3318` wrapper is also outside the
normal artifact. It issues only the new B1-03 immutable identity/plan record,
never execution authority. See [B1-03](../../docs/operations/b1-03-cutover-attestation.md)
for compatibility, same-lock admission and separate production authorization.

## Fixed paths

The production CLI has no path selector, force flag, recovery mode or archive
selector. It only reads:

```text
/var/lib/servora-med/deploy/profile.json
/var/lib/servora-med/deploy/historical-dispositions/6ce4cff0-fa73-450e-b540-3f54ae429e7c.json
/var/lib/servora-med-recovery-archive-staging/6ce4cff0-fa73-450e-b540-3f54ae429e7c/
/var/lib/servora-med-recovery-archive-staging/6ce4cff0-fa73-450e-b540-3f54ae429e7c.stage-receipt.json
/etc/servora-med/servora-med.env
/etc/machine-id
/usr/local/libexec/servora-med/*
/etc/systemd/system/servora-med.service
/etc/chrony/chrony.conf
```

Usage:

```text
profile-reseal --dry-run
profile-reseal --apply --expected-old <64-hex> --expected-candidate <64-hex>
```

## Security contract

- Stable `/var/lib/servora-med/deploy/host.lock`: the wrapper takes the kernel
  lock on fd 9 and `servora_assert_no_pending_attempt` runs before Node. Node
  re-checks the inherited fd 9 inode, owner, mode, link count and `flock`.
- Pending state is fail-closed: `active.json`, `activation.block`, the start
  permit, the recovery systemd drop-in and any reserved initialization abort.
- Profile, disposition, receipt and contract files are opened with
  `O_NOFOLLOW`; root ownership, exact mode and `nlink=1` are enforced, with
  parent-directory checks.
- The old profile is an exact SHA-256 compare-and-swap (`--expected-old`). The
  candidate is built only from live installed bytes and must equal
  `--expected-candidate`.
- The disposition must bind `profileSha256` to the old profile, be
  `ABANDONED_SUPERSEDED / NOT_ACCEPTED`, `terminal=false`,
  `lastSequence=17` and `starts=2`.
- Historical acceptance verification is mandatory even in the core API. A missing
  verifier fails closed; only the exact `IN_PLACE_PRESERVATION_VERIFIED` result
  from the installed controller allows a candidate to be computed.
- The OPS-R4-005 stage receipt must bind the same old profile and disposition;
  the OPS-R4-006 readback verifies all 28 staged files and the exact tree.
- All nine contract values are measured from the live files:
  helper, node, unit, attempt, db guard, reconciliation, controller, TT-A and
  chrony config. No old profile value is trusted for the candidate.
- TT-A must return formatVersion 2 evidence. The environment baseline, machine
  id and read-only PostgreSQL cluster/database identity must match the old
  profile.
- The candidate is canonical `JSON.stringify(record) + "\n"` with exactly the
  six profile keys and nine contract keys.
- Apply writes a same-directory `O_EXCL|O_NOFOLLOW` temp at `0600`, fsyncs it,
  rereads and validates it, performs a final old-profile CAS, `rename(2)`, then
  fsyncs the directory and performs an exact post-rename readback.
- On failure before rename only the tool's own temp file is removed. On failure
  after rename there is no rollback, repair or second write. The staged
  `preserved/profile.json` is the authoritative pre-reseal copy; restoring it
  also requires restoring the old installed tool set and is a separate,
  explicitly authorized operation.

## Install layout

Install the reviewed bytes together, root-only:

```text
/usr/local/libexec/servora-med-profile-reseal/          0750 root:root
  profile-reseal                                        0750 root:root
  profile-reseal.mjs                                    0644 root:root:1
```

`/usr/local/libexec/servora-med/host-operation-lock.sh` must already be the
reviewed `a5564b6e...` file (`0644 root:root:1`). The tool does not create or
reclaim the stable lock.

## Reviewed release identity (audit snapshot, not standing authorization)

The 2026-11-11 read-only production preflight reviewed the following **exact**
release identity. This is historical evidence for a specifically frozen target,
**not** an instruction to use these bytes for a later main commit.

| Field | Reviewed value |
|---|---|
| Target commit | `570710a4ce3cb4cd8748c6e94d45781232b78e82` |
| GitHub push CI | `43079287578` — SUCCESS (server, web, Auth KDF, release-package) |
| GitHub artifact ID | `13885572970` |
| Artifact name | `servora-med-release-570710a4ce3cb4cd8748c6e94d45781232b78e82` |
| Release tarball SHA-256 | `6e68ed862772f691563f47172775deb4fca54ba31716ed985b40f4aa0b89784d` |
| `ops/deploy-production.sh` source SHA-256 | `22fe69e83eda35dc51d5d979dda665d13af09c79157d0123a0b98b9f2933f810` |

The **old** `411251d8` artifact
`8aa70edbacfe88c80ef491e7150f99095be46484797862c97c795d8e145488fb`
must not be substituted for this target; it is not the approved exact-main
artifact and predates the reviewed packaging exclusion.

Before any separately authorized bootstrap, an operator must freeze the target
commit and independently verify the corresponding *completed successful*
exact-head push CI, artifact identity, tarball and one-line checksum sidecar,
and the absence of `ops/recovery-tools/` members. Require `origin/main` to
match the frozen exact-main target at that approval gate. A changed main SHA,
new artifact, differing sidecar, expired/unavailable artifact or live host
drift is a **STOP**: repeat the source/CI/artifact review and obtain fresh
release-specific authority. Do not update a SHA in this README and infer
approval; the release/CI identity belongs in a separately reviewed operator
approval, not an automatically advancing documentation pin.

## Bootstrap sequence

1. Install the exact-main OPS-R4-002 host modules and CLIs only from the
   verified, operator-frozen artifact described above, including the reviewed
   M1 `deploy-production-host` helper
   `3455e5881baf770458bc044ca73c50660b75822ec0827a42c9eb7ea39575363c`.
   Re-check installed bytes against the reviewed manifest; do not assume
   that a source hash proves the live host bytes. Do **not** install the
   `profile-reseal` tool from the artifact: it is deliberately excluded.
2. Transfer this directory separately, verify the manifest hashes below,
   install the wrapper/module layout above and keep the old profile live.
3. Verify `sampleTrustedTime()` returns v2 evidence through the
   **canonical installed** `/usr/local/libexec/servora-med/trusted-time.mjs`
   with SHA-256 `d28fb396...`. A successful sample from a forward-time
   overlay alone does not prove that the canonical module has been upgraded.
4. Issue the historical disposition, then stage and read back the 28 files.
5. Run `profile-reseal --dry-run` and review the candidate hash and changed
   contracts. The expected M1 candidate is
   `a5f2dbd5b17ed55b2b3f46e46c6772a146b5cffd90bee509b3f9a92183b0c86d`.
   The expected old profile is
   `7a26bd58923a567992b9c9ca5abc6cad7922b2ac51c5c0a79e7e839ffacdf31d`.
6. Only after a separately authorized, reviewed `--dry-run` **and
   a separate, explicit owner authorization for `--apply`**, execute the
   atomic re-seal. **A dry-run approval does not authorize `--apply`.**
   The apply authorization must bind the exact live old-profile SHA-256 and
   the exact candidate SHA-256 measured and reviewed in the dry-run.
   Supply **both complete 64-character lowercase SHA-256 values**:
   `profile-reseal --apply --expected-old <full-old-sha256> --expected-candidate <full-candidate-sha256>`.
   The abbreviated audit examples above are not valid executable inputs and
   must never be copied as authority. Any mismatch is STOP; do not force,
   repair, retry or infer authorization from a prior approval.
7. Verify the new profile hash, all nine contracts, env/machine/DB identity,
   TT-A v2 and `verifyHistoricalPreservationGate()`.
8. Only then capture the 67d3318 baseline, issue the new root approval, issue
   the OPS-R4-002 adoption and run attempt-preflight/admission. Each remains a
   separately authorized operation.

## STOP / crash matrix

| Point | State | Required behavior |
|---|---|---|
| Before temp | old profile | Abort; no write |
| During temp write (ENOSPC/EIO) | old profile, partial temp | Remove only own temp; STOP |
| After temp fsync, before rename | old profile, complete temp | Final CAS; abort and remove temp on any mismatch |
| During rename / power loss | atomically old or new | Verify hash; never repair |
| After rename, before dir fsync | old or new (never torn) | Verify hash; STOP if unexpected |
| After dir fsync, before readback | new profile | Readback; STOP on failure |
| Post-rename readback failure | new profile | **No rollback, no repair, no second write** |
| Missing/busy lock | old profile | STOP before any read/write |
| Pending marker | old profile | STOP before any read/write |
| CAS/candidate/contract/env/DB/machine/TT-A/historical mismatch | old profile | STOP before any write |

## Tests

Targeted Linux tests (no 27/27 requirement):

```bash
node --test ops/recovery-tools/profile-reseal.test.mjs
node --test ops/recovery-tools/profile-reseal-failures.test.mjs
node --test ops/recovery-tools/profile-reseal-cli.test.mjs
node --test ops/recovery-tools/profile-reseal-lock.test.mjs
node --test ops/recovery-tools/packaging-exclusion.test.mjs
```

The wrapper integration test is hard-gated to a disposable root Linux
container. The full acceptance image adds a real PostgreSQL cluster for the
database-identity probe:

```bash
docker build -t servora-profile-reseal-test:bookworm - <<'EOF'
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql postgresql-client util-linux \
 && rm -rf /var/lib/apt/lists/*
EOF

docker run --rm -e PROFILE_RESEAL_CONTAINER_TEST=1 \
  -v "$PWD":/work:ro -w /work servora-profile-reseal-test:bookworm \
  node --test --test-concurrency=1 ops/recovery-tools/*.test.mjs
```

The E2E test (`profile-reseal-e2e.test.mjs`) builds a fully synthetic old host
state, installs the real wrapper/module and the real host modules, creates a
real read-only PostgreSQL identity, and runs a successful `--dry-run` and
`--apply` through the actual root wrapper. It verifies the atomic write,
post-rename readback, all nine live contracts, the 26/28 historical evidence
chain, and that every historical byte is unchanged.

A non-privileged container cannot run systemd/chrony/NTS. The E2E therefore
installs a synthetic TT-A adapter at the installed `trusted-time.mjs` boundary
that emits a schema-valid v2 record; the real `validateCurrentTimeEvidence`
still consumes it. Production must install the real `trusted-time.mjs`
(`d28fb396...`), not this test adapter. The E2E never runs on a real host and
refuses to start if any production state path already exists.

## Release-artifact impact

The `ops/recovery-tools/` directory is excluded from `package_artifact()`;
the profile re-seal tool is not shipped and needs separate reviewed,
hash-pinned transfer. The `570710a4...` artifact in the audit snapshot above
was verified to contain no recovery-tool members; the old `411251d8`
artifact must not be used for that target.

**Even a docs-only merge of this README changes the main commit SHA.** An
exact-main release built for that new SHA needs a new successful CI run,
artifact identity, checksum and release-specific approval. Although this
README is excluded from the tarball, neither the earlier target SHA nor its
artifact/CI approval may be silently relabelled for a new main. Conversely,
this README edit does not by itself revoke the integrity of the historical
`570710a4...` artifact; its use is subject to the separately reviewed
freeze/authorization policy. Never infer production authorization from this
document, a successful CI, or an old approval.

The source hashes in the manifest below bind the independently transferred
tool bytes, not any deployment artifact or live profile.

## Source manifest

Reviewed install bytes (2026-11-11):

| File | SHA-256 |
|---|---|
| `profile-reseal` (wrapper) | `dc4be7b49edf294ac6ab3d82b7c588ef75746a5b34a0e3685e904b767050548e` |
| `profile-reseal.mjs` (module) | `c069b9ebdb695987f99525ec481830a1fb5de0c068137053af64c13583f4ca2f` |
| `host-operation-lock.sh` (unchanged dependency) | `a5564b6e82256fed8260a86d8c3d582c009c6fac4f2ad4216a61e566bb5f500e` |

The wrapper pins the module's exact SHA-256; a reviewed module update requires
updating the wrapper constant, the manifest and the review evidence together.

## R1 DB guard transition

`db-guard-transition` is the one-time, root-only, hash-pinned replacement of
exactly one installed management file:
`/usr/local/libexec/servora-med/deployment-db-guard.mjs`. It replaces the old
reviewed bytes (`3ea59315...`, the pre-DEMO-RETIRE-B guard) with the current
guard (`abf4f3bf...`), re-seals the B1-01 fence chain (`manifest` -> `closed` ->
`verification` -> `release-authorization` -> `released`) and updates only two
profile contracts: `dbGuardModuleSha256` and the contract-only `nodeSha256`. It
never touches attempts, approvals, backups, releases, the database or the
service. It is never part of the release artifact and must never be added to
deploy sudoers.

`nodeSha256` is contract-only: `/usr/bin/node` is installed and security-patched
by the OS package manager, so the transition installs no file for it and the
bootstrap manifest stays unchanged (Node has no manifest entry). The sealed
profile still binds the pre-patch Node 22.23.2 hash (`3517c2df...`), so
host-profile verification fails closed with `RECOVERY_HOST_CONTRACT_MISMATCH`;
the transition re-seals that one value to the measured, legitimately patched
Node 22.23.5-1nodesource1 binary (`2f822d54...`, verified against the signed apt
index). The old binary no longer exists, so the live measurement must equal the
pinned new value exactly — any other node binary still stops with
`HOST_CONTRACT_MISMATCH` — while the profile may hold either value
(pre-transition or already re-sealed).

Before any change, and again on every rerun, it:

- re-measures all nine profile contracts from their live sources (as
  `deployment-controller.mjs` `verifyHostProfile()` does) and stops with
  `HOST_CONTRACT_MISMATCH` if any contract other than the guard and the node
  re-seal has drifted, because the re-seal carries
  `verification.checks.profileContracts` forward;
- requires the live profile to bind the OLD guard and the OLD node hash before
  the transition;
- checks the installed fence module hash before `--check` imports it;
- runs only under an interpreter whose `/usr/bin/node` the wrapper has
  pinned to the same `2f822d54...` hash with coreutils, because that
  interpreter takes the node measurement it re-seals.

Install and run (as root; the wrapper requires the module to be
`root:root 0644`, `nlink 1`, in a root-owned, non-group/world-writable path):

```bash
# on the operator Mac, from the exact merged main checkout
ssh root@<host> 'install -d -m 0700 /root/r1-db-guard/staging'
scp ops/recovery-tools/db-guard-transition ops/recovery-tools/db-guard-transition.mjs root@<host>:/root/r1-db-guard/
scp ops/scripts/deployment-db-guard.mjs root@<host>:/root/r1-db-guard/staging/deployment-db-guard.mjs
# on the host, as root
chown root:root /root/r1-db-guard/* /root/r1-db-guard/staging/*
chmod 0750 /root/r1-db-guard/db-guard-transition; chmod 0644 /root/r1-db-guard/db-guard-transition.mjs
sha256sum /root/r1-db-guard/db-guard-transition /root/r1-db-guard/db-guard-transition.mjs /root/r1-db-guard/staging/deployment-db-guard.mjs
/root/r1-db-guard/db-guard-transition --check /root/r1-db-guard/staging   # read-only rehearsal
/root/r1-db-guard/db-guard-transition /root/r1-db-guard/staging           # apply once
```

Compare the `sha256sum` output with the merged main bytes before running. The
read-only rehearsal and the apply each need their own owner authorization.

`--check` writes nothing and requires the pre-transition host. Apply refuses a
pending recovery attempt (the wrapper asserts it under the host lock),
archives the superseded records, profile and guard bytes under
`/var/lib/servora-med/deploy/transitions/r1-db-guard/` (`archive.json`
inventory) and writes `transition.json` on completion. Both receipts list the
`tools` and `contractUpdates` (`old`/`new`) they re-seal. A rerun after an
interruption resumes the same re-seal: from a complete archive that still
matches the live bytes, or after the guard write. It refuses a completed
transition (`TRANSITION_ALREADY_COMPLETE`), live records or profile that are
neither the archived nor the re-sealed bytes (`LIVE_STATE_UNEXPECTED`), and an
archive without `archive.json` (`ARCHIVE_INCOMPLETE`). Such a partial archive
holds copies only; the host is still unchanged, so the operator removes the
partial `transitions/r1-db-guard` directory and reruns.

Approvals issued before the transition and not yet consumed are bound to the
old `profileSha256` and fail closed with `RECOVERY_HOST_PROFILE_MISMATCH`;
re-issue them after the transition.

Rollback is manual, needs its own authorization and is valid **only while the
database is still before migration 080**: the old guard's invariant SQL names
`demo_datasets`, which 080 drops. As root, take the host lock
(`source /usr/local/libexec/servora-med/host-operation-lock.sh;
servora_acquire_host_lock; servora_assert_no_pending_attempt`), restore the
archived `profile.json` and the five bootstrap records (root:root 0600) and
`tool-deployment-db-guard.mjs` as
`/usr/local/libexec/servora-med/deployment-db-guard.mjs` (root:root 0644), then
verify the fence returns `RELEASED`. There is no automatic rollback. The
archived profile still binds the stale `nodeSha256`, so restoring it also
re-opens the recovery contract mismatch until a separately authorized re-seal
updates that value.

## PM recovery flag activation

`pm-recovery-activation` is the root-only, hash-pinned tool that turns
`PAST_MEETING_RECOVERY_ENABLED` on or off without leaving the normal deploy
path or the R4 recovery path unusable.

**Why a tool.** The flag line changes the env file. Two checks see this:

- The attempt-bound R4 routes compare `environmentBaseline(env)` with the
  profile's `envBaselineSha256` (`deployment-controller.mjs`, `forward-host.mjs`).
- Every normal deploy runs the B1-01 fence, which compares the live profile
  hash with `release-authorization.profileSha256` (`PROFILE_DRIFT`).

The existing `profile-reseal` cannot help: it requires an unchanged env
baseline and is bound to the 6ce4cff0 history.

**What it changes.** Exactly these six things, under the host lock:

| File | Change |
| --- | --- |
| `/etc/servora-med/servora-med.env` | Append (enable) or remove (disable) the single line `PAST_MEETING_RECOVERY_ENABLED=true`. Enable refuses any existing line for the key in any spelling; disable accepts only that exact line, once. Owner, group (`servora-med`) and `0640` are preserved. |
| `profile.json` | `envBaselineSha256` only. Every other field and all nine contracts are copied unchanged. |
| `bootstrap/verification.json`, `release-authorization.json`, `released.json` | `profileSha256` and the dependent `verificationSha256` / `authorizationSha256`. `manifest.json` and `closed.json` are never written. |

It never restarts the service. It never touches the database, a release, a
tool or any other env line. It is excluded from the release artifact; never
add it to deploy sudoers.

**Before any write it requires:**

- the stable host lock (the wrapper uses `host-operation-lock.sh`) and no
  pending recovery attempt;
- the env baseline equals the profile;
- all nine contracts, measured live, equal the profile (the re-seal carries
  `verification.checks.profileContracts` forward);
- the machine id matches;
- the installed fence currently allows `deploy`, `postdeploy` and `rollback`;
- the old and next profile hashes from `--check` (`--expected-profile`,
  `--expected-next-profile`).

`--check` also evaluates the planned bytes with the installed fence module
before anything is written.

**Interruption and resume.**

- The plan, with the old and new bytes, is archived under
  `transitions/pm-recovery-flag/pending/` before the first write.
- Writes run in order: profile, env, then the three fence records. From the
  first write until the last record, a normal deploy stops closed at the fence
  (`PROFILE_DRIFT`) and an R4 attempt at the env baseline, so nothing else can
  move these files in between.
- If a run stops part way, rerun the same `--apply` command with the same
  hashes. It finishes only that plan. Before writing, it re-verifies the
  machine id and all nine live contracts against the archived profile, and
  every live file must still be either its archived bytes or its planned
  bytes (`LIVE_STATE_UNEXPECTED` otherwise).
- If it stopped before the first write, the host is unchanged and a deploy
  may since have moved `SERVORA_RELEASE_SHA`. The same command then moves
  the stale plan to `abandoned/` and plans again from the live host under the
  same hashes.
- If it stopped after the last record write (the fence is released again)
  and a deploy has since moved the release lines of the env, the same command
  only finalizes. The env must still have the planned baseline and flag
  state, and it is never rewritten from the archive.
- On completion the archive and its receipt move to
  `transitions/pm-recovery-flag/completed/<UTC>-<direction>/`.

**Run** (as root; the module is `root:root 0644`, the wrapper `0750`):

```bash
# on the operator Mac, from the exact merged main checkout
ssh root@<host> 'install -d -m 0755 /usr/local/libexec/servora-med-pm-activation'
scp ops/recovery-tools/pm-recovery-activation ops/recovery-tools/pm-recovery-activation.mjs \
  root@<host>:/usr/local/libexec/servora-med-pm-activation/
# on the host, as root
cd /usr/local/libexec/servora-med-pm-activation
chown root:root pm-recovery-activation pm-recovery-activation.mjs
chmod 0750 pm-recovery-activation; chmod 0644 pm-recovery-activation.mjs
sha256sum pm-recovery-activation pm-recovery-activation.mjs
./pm-recovery-activation --status
./pm-recovery-activation --check enable
./pm-recovery-activation --apply enable --expected-profile <full-old> --expected-next-profile <full-next>
systemctl restart servora-med.service   # once; then verify /proc/<MainPID>/environ and /api/health
./pm-recovery-activation --status       # flag ENABLED, baseline matches, fence allows deploy
```

Compare the `sha256sum` output with the merged main bytes. Installing the tool,
`--check`, `--apply` and the restart each need their own owner authorization.

**Rollback:** `--check disable`, then `--apply disable` with its two hashes,
then restart once. The rollback restores the pre-activation profile and fence
bytes exactly, provided nothing else changed them in between. Recorded PM data
stays.

**Tests:**

- `node --test ops/recovery-tools/pm-recovery-activation.test.mjs`: synthetic,
  using the real fence module and `environmentBaseline`.
- `pm-recovery-activation-linux.test.mjs`: root, in a container, using the real
  wrapper, `flock`, the lock library and the installed `bootstrap-fence`. CI
  runs both.

## Outcome review

**Legacy releases only.** From [MOD-005 release B](../../docs/backlog/2026-12-12-outcome-review-v3/runtime.md)
the operator controls admission. Do not run this tool for that release or
later. Its env changes cannot switch the stored admission state.

Local review candidate only. Installation, service interruption, activation, restart and opening traffic each remain subject to owner authorization. See the [V3 release contract](../../docs/backlog/2026-12-12-outcome-review-v3/rollout.md). Neither a successful laboratory run nor the presence of the tool authorizes a production operation.

- Install only independently reviewed, hash-verified bytes in `/usr/local/libexec/servora-med-outcome-activation`, root-owned 0700. The wrapper is root:root 0750 and its module root:root 0644. Pin both hashes outside the host. The existing host lock library and deployment contracts must match. No automatic installation, database connection, path override or restart is included.
- The fixed state directory is `/var/lib/servora-med/deploy`. Only compact JSON ending in one LF in a root:root 0600 file is accepted for approvals. Keep the archive, including old env bytes, in root-only storage. Never publish it as evidence. Reserve the shared host lock protocol and freeze every other administrator and deployment mechanism for the window. Verify trusted time independently.
- Use the exact [writer condition](85-outcome-maintenance.conf) as the only loaded drop-in under each of `servora-med`, `servora-med-backup-worker`, `servora-med-backup`, `servora-med-backup-manual` and `servora-med-postdeploy-backup` in `/etc/systemd/system/<name>.service.d/85-outcome-maintenance.conf` with root:root 0644. It is specific to this operation. It must never suppress the R4 recovery permit during ordinary recovery. Any other writer, conflicting policy, pending restore, deploy, predeploy backup or alternate start path requires STOP. Validate the loaded configuration and test an actual restart denial and reboot on a separate matching systemd host before considering installation.
- Persistently isolate incoming writes and automatic starts independently of the CLI. Collect authorized PID, process start, health and release evidence while the old process is healthy. Stop and inhibit the backup timer. Drain transactions and stop the writers. With separate maintenance authority, publish and fsync a root:root 0600 `outcome-writers.block` in the state directory, then fsync the directory. Its exact compact JSON keys in order are kind (`OUTCOME_WRITER_DRAIN`), direction and writerGeneration (SHA-256 of the independently observed old generation record), followed by one LF. Confirm the writer condition is effective. Check that the timer and service cgroups are empty, then perform pending-work and database verification and seal the preflight. A live unit, a populated control group, a reused PID or a barrier created after the measurement causes STOP. Retain the external guard before, during and after the local one. Check that no pending command, background process or direct DB writer can enter after the observation. No admission decision may depend on wall clock alone.
- `outcome-preflight.json` is a trusted external attestation of the observed host, not a replacement for measuring it. Include release (40 lowercase hex), schema (`083_outcome_review`), profile (SHA-256), positive pid, startedAt and observedAt in epoch milliseconds, zero pendingIntents, pendingAttempts, pendingRestores and detachedWriters. Use the final post-drain measurement for observedAt. Include writerSet, the SHA-256 of compact JSON with keys writers (the five full .service unit names in order above) and timer (`servora-med-backup.timer`) plus LF. Independently verify completeness against the authorized release. Affirm extendedMetadata=false only after ruling out xattrs, additional ACLs, capabilities, default ACLs or nonstandard labels on targets and staging. Hosts requiring those attributes are unsupported. Include lowercase SHA-256 values for writerGeneration, ledger, database, localHealth and externalHealth. Database hashes the exact profile databaseIdentity JSON plus LF, independently matched to the live DB. Store hashes of approved measurement records and retain the records independently. Check the actual running flag against the file. Verify the old generation, ledger and health again before stopping. If trustworthy measurements or a matching writer generation are unavailable, stop.
- `--status` and `--check enable` or `--check disable` do not change the host files. Check the direction, every old and candidate hash and mode, lock identity, tool fingerprints, nonce, deadline and preflight in the plan. Use only its full 64-character SHA-256 over compact plan JSON plus LF. A fresh check produces a new plan. Never combine directions or plans.
- An owner grant in `outcome-approval.json` binds operation `apply`, direction, digest, nonce and deadline from that plan. The admission window is 15 minutes. `--apply <direction> --digest <digest>` archives the old bytes, preflight, grant and plan under the existing writer barrier before publishing the management barrier, validates drained services and writes profile, env and three fence records in order. A published archive consumes the grant. No second apply. A crash before the archive rename leaves only unpublished staging and no target changes. After publication use only `--resume <direction> --digest <digest>` for the exact archive. A pre-barrier resume also requires a live grant. A different prefix, missing or foreign barrier, conflicting activity or uncertain state requires STOP and independent reconciliation. Never delete markers manually or reverse automatically.
- Treat a visible final fence as provisional until directory fsync, full readback, normal fence checks and the archived receipt have all succeeded. Resume uses the archived preflight even if the live evidence is replaced. It resynchronizes renamed targets and verifies any existing receipt. Status under maintenance reports barrier and receipt presence only. A completed finish can be verified again under the same drained conditions before restart. The tool returns the receipt hash and leaves maintenance active. After independent offline verification, an additional `outcome-finish.json` with operation `release-maintenance`, digest, receiptSha256 and a fresh deadline at most 15 minutes ahead authorizes `--finish <direction> --digest <digest>`. This archives closure and releases the two local markers. It must only be used with the independent ingress, automatic-start and management freeze still intact.
- A separately approved single service start and live verification are required before ending external maintenance. Check new process identity and generation, all four flags, unchanged release, schema, health, errors, no pending work, normal fence and feature state. Record the offline receipt, process change and closure as separate UTC events. Disable requires an entirely new plan. Never downgrade 083, reopen prior offers or replay effects on shutdown.
- Local Linux tests exercise actual root file operations, locking, signal death and resume with a simulated service manager. They do not verify the deployment host, systemd semantics, a physical power cut, external admission isolation or live DB and health evidence. Keep production on hold pending those checks.
