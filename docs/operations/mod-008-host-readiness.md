# MOD-008 · Product dependencies and host readiness

Source review on 2026-12-13 against `d4b351c0`. Applies
[MOD-007](../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries).
On 2026-12-13 the production host completed the one-time transition
from `0f20b0df`. See the [installation evidence](mod-010-acceptance.md#observed-results).
A merge or normal Production Deploy leaves the installed guard unchanged.
Verify other hosts independently before assuming the guard is present.

## Who consumes each decision?

The [workflow](../../.github/workflows/deploy-production.yml),
[runner](../../ops/deploy-production.sh), [host tools](../../ops/scripts/)
and [recovery tools](../../ops/recovery-tools/) have no active reader or
writer for individual product flags or operator state in this review.
The indirect coupling is the protected environment file. Editing even an
unused legacy line changes [environmentBaseline](../../ops/scripts/deployment-controller.mjs).
Keep those bytes intact. Only schema and release identity have their
existing separate treatment.

The [configuration loader](../../server/src/config.ts), [startup](../../server/src/index.ts)
and [application wiring](../../server/src/app.ts) distinguish initial values
from settings that still govern behavior on every process start.

| Input or operation | Consumer | Owner and disposition |
| --- | --- | --- |
| OVERVIEW and MESSAGING | [Takeover](../../server/src/modules/installation-modules/takeover.ts), access gates, messaging delivery | Keep the installation operator, versioned DB state and atomic audit. Env supplies only the initial value. |
| PAST_MEETING_RECOVERY and JOB_OUTCOME_REVIEW | [JobCard admission](../../server/src/modules/job-cards/outcome-admission.ts), [operator transactions](../../server/src/modules/operator/repository.ts) | Follow the [MOD-009 retirement criteria](mod-009-core-admission.md). PM is checked in the DB. Assignment and lateness prerequisites still come from process configuration. |
| Retired PM/V3 host writers | Original maintenance records | Historical. Follow the [retirement boundary](../../ops/recovery-tools/README.md#product-module-changes) for unfinished operations. Source removal says nothing about installed copies. |
| CALENDAR_ENABLED | Calendar routes, reminders, manual occupancy, Overview | Move optional behavior to the application only with queue reconciliation. Keep staff occupancy in Core under SCH-001. |
| JOB_ASSIGNMENT_WINDOW_ENABLED | Offers, expiry, policy and V3 prerequisite | Keep JobCard ownership. Review retirement of the rollout flag with live offer continuity and old-reader compatibility. |
| LATENESS_ALERTS_ENABLED | Alert worker and V3 prerequisite | Keep incident semantics and V3 dependency with JobCard. Move any routine notification choice only with delivery continuity. |
| OVERDUE_SCANNER_ENABLED | Breach scanner | Keep the incident producer in Core. Evaluate rollout flag retirement separately from reminder preferences. |
| OVERDUE_REMINDER_ENABLED | Reminder and escalation worker | Move any routine preference to application policy with quiet hours, retries and delivery deduplication preserved. |
| SALE_DELIVERY_ATTEMPTS_ENABLED | [Delivery chain reads and command](../../server/src/modules/job-cards/service.ts) | Sales owns admission. Preserve the evidence and activation conditions. Review retirement after rollout. |
| CRM_DUPLICATE_COMPARISON_ENABLED | Route registration and evidence keyring | CRM owns availability. Keep key custody in infrastructure. Prove readiness and restore before changing admission. |
| ACTION_SCOPED_GEOLOCATION_ENABLED | JobCard capture and reverse geocoder | JobCard owns capture policy and replay. Keep provider credentials and limits in infrastructure. |
| WEB_PUSH_ENABLED | Notification producers, subscriptions and dispatcher | Keep VAPID secrets in infrastructure. Separate delivery policy only with queue and retry continuity. |
| Backup configuration, host locks, DB identity, time and recovery | Backup and R4 tools | Keep operational controls and their existing authorizations. |

The nine startup flags remain in effect. This inventory grants no activation
and creates no new customer packages. ENG continues under its own contracts.
[Boundary tests](../../ops/tests/product-switch-boundary.test.mjs) cover
literal references in operational sources and verify that edits still
affect the baseline. The tests cannot establish all dynamic dependencies.

## Early check for normal deploy and maintenance

Today the [helper](../../ops/scripts/deploy-production-host.sh) calls
`bootstrap-fence deploy` before the lock and again under the stable host
lock. The [guard](../../ops/scripts/bootstrap-fence.mjs) authenticates the
profile bytes and management manifest. The [installed MOD-008 version](../../ops/recovery-tools/host-readiness.patch)
also compares the nine fixed file contracts in that profile with live files,
before staging, backup, service stop or migration. It checks the resolved
Node binary, systemd unit, Chrony configuration, installed deploy helper,
attempt module, DB guard, reconciliation module, controller and trusted
time module. A changed file reports `BOOTSTRAP_FENCE_CONTRACT_DRIFT_<key>`.
Missing or unsafe inputs fail closed. Only fixed contract names are exposed.

The existing guard gets the phase and attempt ID, without migration scope.
The installed version therefore stops **all normal deploys** on a file mismatch,
including zero-migration releases. This scope follows the accepted
[MOD-008 decision](../../DECISIONS.md#mod-008--host-readiness-before-normal-deployment).
Rollback, postdeploy and attempt-bound operations keep their existing checks.
The file check does not assess effective systemd settings, trusted time,
live database identity, backup freshness, env equivalence or recovery as
a whole. It assumes a functioning trusted OS and Node interpreter.

### One-time infrastructure transition

The [wrapper](../../ops/recovery-tools/host-readiness-transition) runs
only as root for separately authorized infrastructure maintenance. It
uses the existing host lock and refuses pending attempts, activation
barriers and initialization reservations. Keep it out of deploy sudoers
and the release archive. Until installation is verified on the target,
continue the [existing checks](production-deployment.md#host-package-updates-and-the-sealed-host-profile).

1. On a clean reviewed commit, stage a private bundle as an ordinary user
   outside the checkout. Use a fresh directory. The [builder](../../ops/recovery-tools/stage-host-readiness.mjs)
   verifies both original and candidate guard hashes. Record all five
   hashes with the reviewed commit before transfer.

   ```sh
   node ops/recovery-tools/stage-host-readiness.mjs /tmp/mod008-review
   (cd /tmp/mod008-review && sha256sum bootstrap-fence.mjs bootstrap-fence.sh host-readiness-transition host-readiness-transition.mjs normal-deploy-transition.mjs)
   ```

2. During the authorized maintenance window, suspend competing host work.
   Transfer the five reviewed files to a fresh root-owned 0700 directory
   under `/root`. Compare the transferred hashes with the independent
   review values, including the wrapper. Use root:root with mode 0755 for
   `bootstrap-fence.sh` and `host-readiness-transition`, and 0644 for the
   three modules. Run only the wrapper from this directory. Its
   [module](../../ops/recovery-tools/host-readiness-transition.mjs) uses
   the staged guard and the existing OPS-DEPLOY-002 record encoder.

3. Run `./host-readiness-transition --check`. Require successful exit,
   `writes=0`, and for a fresh transition `position=0`, `goal=7`. The
   check holds the existing lock, validates the old and projected
   inventories in memory and compares the nine live contracts. It never
   creates a missing lock. Stop on drift or an unexpected position.

4. For an approved installation run `./host-readiness-transition --apply`.
   The first write archives the original seven files under
   `/var/lib/servora-med/deploy/mod008-original.json`, mode 0600, bound to
   the original profile hash. Preserve this archive. The only installed
   replacements under `/usr/local/libexec/servora-med/` are
   `bootstrap-fence.mjs` and `bootstrap-fence`. The five bootstrap records
   follow in order from manifest through released. The profile, environment,
   service, database, deploy helper and release pointer remain unchanged.
   Require `verified=true` and a subsequent check at position 7.

5. After installation or host maintenance, run the read-only
   `/usr/local/libexec/servora-med/bootstrap-fence deploy` while idle.
   Require successful exit and JSON fields `state=RELEASED` and
   `fileContracts=PASS`. A predecessor lacks the second field. The guard
   issues no approval and never deploys. Normal deployment already invokes
   this guard twice. No extra per-release operator step is needed.

### Interruption and reversal

Keep other host work paused. Reuse the exact reviewed bundle. The
`position` field counts files already at the target version **before**
the command. Only an ordered prefix of the seven new files with the
remaining files at their archived values can resume. After an interruption,
run `--check` again. A verified interrupted installation can continue with
`--apply`. If interrupted before archive publication, the original files
must still be intact. Preserve any leftover private scratch files for review.

For an authorized reversal of this maintenance change, use
`./host-readiness-transition --check-rollback` then
`./host-readiness-transition --rollback`. The original archive is required.
Writes proceed in reverse order. Repeat the same check and direction after
interruption. Verify position 0, the original guard's RELEASED response
without `fileContracts`, and unchanged profile and service. Both directions
skip files already at their destination. Never use this procedure as an
application rollback or to work around actual infrastructure drift.

Stop for manual review on any unknown file state, later profile change,
corrupt archive, outstanding operation or failed probe. Do not hand-edit
records, remove the archive or run an old installer to force progress.
Application rollback and attempt recovery retain their own prerequisites.

## Verification

Run `node --test ops/tests/host-readiness.test.mjs ops/tests/product-switch-boundary.test.mjs`.
The transition tests enumerate all 128 old/new file combinations and admit
only the eight ordered positions. The [isolated Linux test](../../ops/tests/host-readiness-linux.test.mjs)
exercises the real wrapper and deploy helper on an empty temporary filesystem.
It tests interrupted states in both directions, pending work, lock contention,
corrupt inputs, preservation of the profile and rejection of both normal
release types on drift. Healthy deployments stop at missing release arguments
after the two guard reads. This rehearsal performs no live migration, power-loss
test or production recovery.
