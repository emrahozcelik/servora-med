# MOD-008 · Product dependencies and host readiness

Source review on 2026-12-13 against `d4b351c0`. Applies
[MOD-007](../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries).
The file check below is a staged infrastructure candidate. A merge or
normal Production Deploy leaves the installed guard unchanged.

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
| PAST_MEETING_RECOVERY and JOB_OUTCOME_REVIEW | [JobCard admission](../../server/src/modules/job-cards/outcome-admission.ts), [operator transactions](../../server/src/modules/operator/repository.ts) | Keep Core policy and DB controls during MOD-009 review. Never delete rows to retire a control. PM is checked in the DB. Assignment and lateness prerequisites still come from process configuration. |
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
profile bytes and management manifest. The candidate also compares the
nine fixed file contracts in that authenticated profile with live files,
before staging, backup, service stop or migration. It checks the resolved
Node binary, systemd unit, Chrony configuration, installed deploy helper,
attempt module, DB guard, reconciliation module, controller and trusted
time module. A changed file reports `BOOTSTRAP_FENCE_CONTRACT_DRIFT_<key>`.
Missing or unsafe inputs fail closed. Only fixed contract names are exposed.

The existing guard gets the phase and attempt ID, without migration scope.
The candidate therefore stops **all normal deploys** on a file mismatch,
including zero-migration releases. Review that scope before installation.
Rollback, postdeploy and attempt-bound operations keep their existing checks.
The file check does not assess effective systemd settings, trusted time,
live database identity, backup freshness, env equivalence or recovery as
a whole. It assumes a functioning trusted OS and Node interpreter.

### Review and one-time infrastructure handoff

1. From a clean checkout, stage copies as an ordinary user in a new private
   directory outside the checkout. The [builder](../../ops/recovery-tools/stage-host-readiness.mjs)
   verifies OPS-DEPLOY-002 input hashes and both output hashes. It has no
   install action. Historical guard files and transition pins stay unchanged.

   ```sh
   node ops/recovery-tools/stage-host-readiness.mjs /tmp/mod008-review
   ```

2. Before use on a host, separately review the two installed replacements
   under `/usr/local/libexec/servora-med/` (`bootstrap-fence` from the shell
   candidate, 0755, and `bootstrap-fence.mjs`, 0644, both root-owned).
   Require the established exclusive host lock, no pending operation,
   verified predecessors and a rehearsed interrupted-transition and rollback
   path. Both manifest entries change. Preserve the previous bytes and
   update the dependent closed, verification, authorization and released
   records through a reviewed transition. The two files are outside the
   nine profile hashes. Do not rewrite the profile or product settings.
   This slice ships no live transition or sudo change. Do not copy either
   file over an active installation.
3. Until that handoff, use the [existing maintenance checks](production-deployment.md#host-package-updates-and-the-sealed-host-profile).
   After verified installation, a host administrator can run the fixed
   read-only guard after maintenance while the host is idle.

   ```sh
   /usr/local/libexec/servora-med/bootstrap-fence deploy
   ```

   Require successful exit, `state=RELEASED` and `fileContracts=PASS`
   in the JSON response. An older guard lacks the last field. This command
   never deploys or issues an approval. On failure identify the affected
   infrastructure contract and resolve it before a migration release.
   Never re-seal automatically or invoke attempt preflight as a probe.

## Verification

Run `node --test ops/tests/host-readiness.test.mjs ops/tests/product-switch-boundary.test.mjs`.
The [isolated Linux test](../../ops/tests/host-readiness-linux.test.mjs)
uses the real helper and fixed paths on an empty container filesystem.
It deliberately omits release arguments to stop the healthy path after
both guard calls. It checks rejection of drift and preservation of the
profile and fence records. It performs no migration or live recovery.
