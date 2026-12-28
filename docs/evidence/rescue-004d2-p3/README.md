# RESCUE-004/D2 P3 Review Corrections — Local Acceptance

Captured on November 29, 2026 from source commit
`c4f378d762daec6d7595413e25d011a2eea69236`
(`fix(web): replace vague end-only status label and dedupe zero-boundary copy`)
on branch `fleet/20261129-185442-deepseek-7478`.

The source commit is the single direct child of the delegated base
`062e8c325281be27d818a539f380bd942e573b8f` (`062e8c3`,
`docs(evidence): record RESCUE-004/D2 AppShell acceptance`). This evidence
commit is a direct child of `c4f378d` and changes only
`docs/evidence/rescue-004d2-p3/**`. No push, PR change, merge, deployment,
production write, credential change, or server change was made.

## Review findings that drove this correction

This run continued the saved local P3 work in the same worktree instead of
reimplementing it, and applied two reviewer findings:

- **P3-2** added a duplicate unknown-start duration row and left the vague D1
  chip (`Planlanan zaman sınırı bilinmiyor`) in place for an end-only schedule.
- **P3-1** repeated the D1 chip sentence (`Planlanan başlangıç saati geldi` /
  `Planlanan bitiş saati geldi`) inside the shared duration row, and the normal
  offer row at exact zero read `Yanıt süresi: Yanıt süresi doldu`.

## Product correction

### P3-2 — the status chip replaces the generic label; no invented row

`describeAppointmentTimeFact` (`web/src/jobs/manager-recovery-policy.ts`) keeps
the D1 status vocabulary unchanged. Only the `UNKNOWN` branch is refined:

- `missingStartBound` **and** a validated `scheduledEndDeltaMs` → the chip names
  the missing start: `Planlanan başlangıç bilinmiyor`.
- `missingStartBound` and no validated end delta → the generic
  `Planlanan zaman sınırı bilinmiyor` is retained.
- start bound present → the existing subject-specific unknown wording is
  retained (`Planlanan zaman durumu bilinmiyor` for `GENERAL_TASK`,
  `Randevu zaman durumu bilinmiyor` otherwise).

`AppointmentDurationSign`/the invented `startSign: 'unknown'` row is removed.
`describeAppointmentDurationFacts` no longer states anything about a missing
start: the end-only schedule shows its own validated end fact only. The D1
`appointmentStatus`, glyph, tone, and every other chip branch are untouched.

### P3-1 — contextual exact-zero copy, stated once

`formatDurationDeltaMs` and its boundary sentinel (`sınır geldi`) are unchanged
and keep their existing tests. Contextual copies live at their consumer:

- offer deadline: `Yanıt süresi doldu`;
- planned start: `Planlanan başlangıç saati geldi`;
- planned end: `Planlanan bitiş saati geldi`.

The exact-zero sentence is owned by the D1 chip wherever that chip announces the
same boundary. `describeAppointmentDurationFacts` suppresses the boundary row
text only when `appointmentStatus` proves the chip says it (`START_REACHED` /
`END_REACHED`), so an independent bound is never lost when the chip does not
state it (for example the legacy inconsistent-end `UNKNOWN` case still renders
`Planlanan başlangıç saati geldi` in the shared row). This also removed the
extra exported `describeAppointmentDurationDisplayFacts` helper: one policy
function now owns the whole fact vocabulary, and both render sites use it.

In the normal offer section (`web/src/jobs/AssignmentOffer.tsx`) the row keeps
its `<dt>Yanıt süresi</dt>` and renders only `doldu` at the boundary, so the
combined row still reads `Yanıt süresi doldu` without repeating the subject.
No `dt`/`dd` structure, `data-assignment-offer-deadline-delta` attribute,
icon, or layout changed.

The central duration path keeps the strict order guard added earlier: two
protocol-valid, sign-aligned, individually gated planned deltas that are equal
or inverted cannot describe the persisted strictly positive
`scheduledEndsAt > scheduledAt` interval (schema 043), so both fail closed while
the offer delta, D1 facts, and one-sided/legacy values stay intact.

## Behavior at exact zero

| Scenario | D1 chip | Shared `Zaman sınırı` row |
| --- | --- | --- |
| start exactly now, end later | `Planlanan başlangıç saati geldi · bitiş henüz geçmedi` | `Planlanan bitiş: 1 saat kaldı` |
| end exactly now, start earlier | `Planlanan bitiş saati geldi` | `Planlanan başlangıç: 1 saat geçti` |
| end-only schedule, end later | `Planlanan başlangıç bilinmiyor` | `Planlanan bitiş: 1 gün 3 saat kaldı` |
| end-only schedule, end exactly now | `Planlanan başlangıç bilinmiyor` | `Planlanan bitiş saati geldi` |
| start and end both unknown | `Planlanan zaman sınırı bilinmiyor` | no duration row |

## Files changed by the source commit

- `web/src/jobs/manager-recovery-policy.ts`
- `web/src/jobs/AssignmentOffer.tsx`
- `web/tests/rescue-004d2-recovery-durations.test.tsx`
- `web/scripts/connected-workflows-recovery-acceptance.mjs`

`ManagerRecoverySection.tsx` and `ManagerRecoveryDrawer.tsx` return to the
already-integrated single-facts call; they carry no diff against the base.

## Regression evidence

`web/tests/rescue-004d2-recovery-durations.test.tsx` asserts:

- exactly one `Planlanan başlangıç saati geldi` in the rendered recovery
  section, no `[data-recovery-start-delta]`, and the independent
  `Planlanan bitiş: 1 saat kaldı` end row;
- exactly one `Planlanan bitiş saati geldi`, no `[data-recovery-end-delta]`, and
  the independent `Planlanan başlangıç: 1 saat geçti` start row;
- end-only: chip is `Planlanan başlangıç bilinmiyor`, the old generic
  `Planlanan zaman sınırı bilinmiyor` is absent, there is no start row, and the
  independently shown end row remains;
- both-unknown (appointment and `GENERAL_TASK` planned): facts stay `null` and
  the generic `Planlanan zaman sınırı bilinmiyor` chip remains, without
  `Randevu` terminology for a general task;
- the normal offer section at exact zero renders `dt=Yanıt süresi` plus
  `dd=doldu` (the row still reads `Yanıt süresi doldu`);
- the central order guard fails both planned deltas closed for both-positive
  reversed, both-negative reversed, positive equality, and zero equality, while
  keeping the offer delta, valid pairs, and one-sided data.

The committed test file fails 6/11 against the pre-fix source of the two changed
source files ([p3-red-before-fix.log](logs/p3-red-before-fix.log)) and passes
11/11 after the fix ([web-tests-focused.log](logs/web-tests-focused.log)).

## Verification

All commands ran from `web/` with
`PATH=/opt/homebrew/opt/node@22/bin:$PATH` (Node `v22.23.3`), `TZ=UTC`.

| Check | Command | Result |
| --- | --- | --- |
| Build / typecheck | `npm run build` | passed (`tsc -b` + `vite build`; [web-build.log](logs/web-build.log)) |
| Focused suites | `npx vitest run tests/duration.test.ts tests/rescue-004d2-recovery-durations.test.tsx tests/rescue-004d-recovery-timing.test.tsx tests/rescue-004d tests/rescue-004d1-recovery-freshness.test.tsx tests/rescue-003b tests/assignment-offer-detail.test.tsx tests/assignment-offers-overview.test.tsx tests/job-detail.test.tsx` | passed, 8 files / 271 tests |
| Full web suite | `npx vitest run` | passed, 285 files / 3866 tests ([web-tests-full.log](logs/web-tests-full.log)) |
| AppShell 7-mode acceptance | `FLEET_EVIDENCE_DIR=… CONNECTED_VISUAL_SOURCE=c4f378d762daec6d7595413e25d011a2eea69236 node scripts/connected-workflows-recovery-acceptance.mjs` | passed, `completed: true`, `issues: []` ([appshell-7mode-summary.log](logs/appshell-7mode-summary.log)) |
| Whitespace contract | `git diff --check 062e8c325281be27d818a539f380bd942e573b8f HEAD` | clean |

### Seven-mode matrix (real AppShell, production CSS)

| Mode | Viewport | DPR | Text scale | Document width | Min target |
| --- | --- | --- | --- | --- | --- |
| small-mobile | 320×800 | 1 | 100% | 320 | 44 px |
| phone | 390×844 | 1 | 100% | 390 | 44 px |
| tablet | 768×1024 | 1 | 100% | 768 | 44 px |
| desktop | 1440×900 | 1 | 100% | 1440 | 44 px |
| text-200 | 390×844 | 1 | 200% | 390 | 88 px |
| reflow-400-equivalent | 320×225 | 4 | 100% | 320 | 44 px |
| reduced-motion | 390×844 | 1 | 100% | 390 | 44 px |

Min target is the minimum across the raw `samples.targets` and
`samples.drawerTargets`; at 200% the page trigger alone is 181.19 px and the
44 px control contract is enforced per drawer target, so the effective minimum
is 88 px. All other modes hold 44 px.

- `keepTimeMatrix`: 7/7; `slotComparisonMatrix`: 7/7; no horizontal overflow in
  any mode; slot comparison stays flattened, single-heading, and status-region
  mounted; Source Sans 3 loaded in every mode.
- `recoveryTimingD1`: 11/11 true; `recoveryTimingD2`: 14/14 true, including
  `offerExpiredPastAndExactZeroWithoutRepeatingDt`,
  `exactZeroStartCopyOwnedByD1Chip`, `exactZeroEndCopyOwnedByD1Chip`,
  `endOnlyChipNamesMissingStart`, and
  `endOnlyZeroChipNamesMissingStartWithBoundaryEnd`.
- D2 captures: `recovery-durations-offer-open-390`,
  `offer-expired-past-390`, `offer-expired-zero-390`, `start-zero-390`,
  `end-zero-390`, `end-only-390`, `end-only-zero-390`, plus
  `change-request-320` and `change-request-1440` for breakpoint continuity.

## Fixture note

The acceptance runs the real `web/` entry, `AppShell`, `JobDetail`,
`ManagerRecoverySection`/`ManagerRecoveryDrawer`, `AssignmentOfferSection`, and
production CSS against a deterministic in-script mock of the API boundary. The
fixture is synthetic (Anadolu Dental Polikliniği product delivery, `org-1`,
staff/manager records) and contains no production data. The server clock is
fixed at `2026-11-26T11:00:00.000Z`; the UI is rendered in
`Europe/Istanbul`, and the runner is executed with `TZ=UTC`. Durations are
server-shaped millisecond deltas relative to that fixed `evaluatedAt`; the
browser performs no date arithmetic. End-only fixtures pass
`scheduledAt: null` with a real `scheduledEndsAt`; the both-unknown fixture
passes both as `null`.

## Evidence layout

- [measurements.json](measurements.json) — raw 7-mode report, D1/D2 lane results,
  targets, overflow, fonts, `completed`, `issues`.
- [comparison-vs-a.json](comparison-vs-a.json) — comparison against the
  RESCUE-003 baseline (`d2bc099…`), candidate `c4f378d…`.
- [screenshots/](screenshots/) — exact-zero offer, start, end, end-only,
  end-only-zero, and breakpoint captures, plus the surrounding AppShell flow
  captures used to confirm no regression:
  [decision-reschedule-wheel-open.png](screenshots/decision-reschedule-wheel-open.png),
  [recovery-timing-open-error-390.png](screenshots/recovery-timing-open-error-390.png),
  [recovery-keep-time-pending-390.png](screenshots/recovery-keep-time-pending-390.png),
  [recovery-timing-invalidated-reschedule-success-390.png](screenshots/recovery-timing-invalidated-reschedule-success-390.png).
- [logs/](logs/) — red-before-fix, focused and full Vitest, build, source state,
  and the 7-mode summary.

## Scope

Local-only evidence. No GitHub, PR, hosted CI, push, merge, or deployment was
used. No server, schema, API, or business rule change is part of this slice.
