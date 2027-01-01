# MOD-005 · Outcome review

## Current scope

[MOD-007](../../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries)
places V3 and [PM](../../operations/pm-runtime.md) in the Core JobCard
lifecycle. [MOD-009](../../operations/mod-009-core-admission.md)
defines when the temporary admission controls can retire. JobCard still
decides which action a particular actor may take.

The [MOD-011 bridge](../../operations/mod-011-core-admission.md#bridge-scope)
requires verified on/on decisions and both prerequisites. It rejects both
operator writes. The switching instructions below apply only to the
pre-bridge writer. The [Core runtime](../../operations/mod-011-core-admission.md#core-runtime)
retains startup validation. Outcome admission and accepted-meeting reset
use both prerequisites without reading module rows. Finalization still
checks proof, versions, writer generation and reservation expiry.

**Production Core transition completed on 2026-12-14.** See the
[MOD-011 closeout](../../operations/mod-011-core-admission.md#production-closeout--2026-12-14).
On the accepted Core runtime there is no operator V3 switch. Use JobCard
eligibility and the startup integrity/prerequisite checks; for a code change
follow [Production Deploy](../../operations/production-deployment.md).
Keep the environment and R4 profile unchanged. The takeover and switching
procedures below are historical instructions for supported pre-bridge
installations only; do not use them to reactivate a retired key.

## First V3 takeover only

### Release A · rollback compatibility

Deploy A first with unchanged configuration. It creates no V3 row and exposes
no new operator action. Verify schema 083, current effective flags, backup,
health and release identity. A accepts only the initial V3 takeover matching
the existing setting. Rehearse B startup and rollback to A before switching.
The pre-A application cannot start once the V3 row exists. Never point an
automatic rollback at that release. After the first operator change retain
a runtime-aware rollback target and use forward repair on ambiguity.

### Release B · operator action

Use the existing operator module list, status, description, P-01 single row
action and P-02 ConfirmationAction with consequences and preserved actions.
Keep keyboard focus, error recovery, audit and version conflict behavior.
No customer menu, role, new surface, layout or control. Use the existing
JobCard policy for discovery even when admission is closed.

Deploy B only after A is the verified previous release. The transition
itself adds no migration. Keep one writer generation and preserve the
exact env and R4 records. Take over JOB_OUTCOME_REVIEW_ENABLED once,
default off. An existing row wins on every later start.

## Switching and recovery

**Pre-bridge only.** For Core restore and rollback use the
[MOD-011 transition and recovery contract](../../operations/mod-011-core-admission.md).
Do not return to a mutable pre-bridge writer after retirement.

1. Verify stored state and audit. MOD-009 stops startup for an unknown
   state key or a missing row with any module audit history, including
   a surviving operator change alone. After PM takeover, the
   original V3 A/B binaries cannot start because they lack the PM key. Select a rollback target
   that supports both records and their versions, even with no migrations.
2. After deployment, complete health, backup and release checks before any
   operator action. To enable V3, confirm assignment window, lateness
   alerts and PM are enabled. Check a permitted job's actions with the right
   role. The discovery header only indicates reader support.
3. In /operator/modules select Sonuçlandırma incelemesi and confirm. The
   existing MODULE_MANAGEMENT session, origin check, expectedVersion and
   audit transaction apply. Check the updated version and the effective
   actions on a fresh read. Customer ADMIN credentials cannot switch it.
4. Both write phases and the accepted-meeting reset decision use the
   transaction's module row lock. The operator waits for in-flight work
   and refuses an unexpired APPLY_OUTCOME or REPORT_OUTCOME reservation.
   Retry OUTCOME_BUSY after completion or expiry. On version conflict
   refresh first. A stale finalizer cannot cross module versions.
5. To close admission, switch off through the same panel. Existing receipts
   replay, pending reviews allow return or withdrawal, and existing plans
   and approvals keep their normal rules. Never delete events, reopen offers
   or run the legacy activation tool. After the first switch A refuses the
   changed version even if the stored value matches the original again.
   Use a compatible release as described in step 1.
6. After restore check the stored module value, operator audit, reservations,
   dependencies and outstanding outcomes before reopening traffic. Keep
   the existing operator session reset and independent recovery controls.

## Pre-bridge local verification · 2026-12-13

- PostgreSQL 17.12, synthetic schemas through 083. Release A passed both
  registry and takeover suites. Exercised the compiled A → B → A → B
  takeover functions against one schema. The first rollback preserved all
  state. After each operator switch A refused startup and B retained the
  decision. This was a database rehearsal, not a host deployment.
- Run `npm run build` in server and web. With the isolated test environment
  run `npm test -- --run` in server targeting the registry, operator,
  messaging, config and outcome-review PostgreSQL suites. The MOD-005 cases
  cover access, prerequisites, concurrent version checks, share-lock
  exclusion, active reservations, stale finalization, replay and lost state.
- Web checks use `npm test -- --run tests/operator-area.test.tsx tests/messaging-module-switch.test.tsx tests/outcome-review.test.tsx`.
  The 30 tests passed. For UI-003 run
  `OUTCOME_OPERATOR_CAPTURE=1 node scripts/operator-modules-capture.mjs`
  in web after the server build. Playwright Chromium 140, tr-TR, Istanbul,
  fixed fixture clock, simulated operator API, real registry labels and CSS.
  At 320×720, 390×844 and 1440×900 both dialogs passed horizontal overflow,
  switch sizing, consequence lists, Space, Escape and focus return checks.
  The actions stayed in view. Local captures only. Screen reader, native
  zoom and independent UI acceptance remain unverified.
- Host deployment, production operator accounts, live activation, disaster
  recovery and hosted CI are separate from these checks.

The opt-in browser and mixed-version tests passed on the development snapshot
with a loopback database named servora_med_test_outcome_mod005. Run the
outcome-review PostgreSQL suite with OUTCOME_MIXED_VERSION=1, OUTCOME_OLD_WEB
pointing at the built d5ae4c7 web checkout and OUTCOME_BROWSER_DIR pointing to
a private evidence directory. The pre-bridge test started with admission off, called the
authenticated operator PUT on the running API, verified T1, T2, E1, S1 and G1–G6
through real HTTP browser sessions, then switched admission off on that same
API. All ten synthetic jobs reached COMPLETED without a fabricated start.
The old tab read every completed job. The browser did not log into production.

The MOD-011 fixture starts from verified on/on records, expects rejection
of a cached operator PUT and checks readiness again after the jobs complete.
The operator capture now checks the two remaining actions using an old
four-key response. The historical browser results above cover the earlier
release only.
