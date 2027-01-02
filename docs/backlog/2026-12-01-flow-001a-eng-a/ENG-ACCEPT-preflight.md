# ENG-ACCEPT · preflight and evidence matrix

Use [the release order](ENG-yol-haritasi-ve-karar-kaydi.md#8-uygulama-sırası-ve-kabul)
and [the FP scenarios](ENG-B-follow-up-planning.md#8-acceptance-scenarios--implementation-evidence-required).
This checklist includes isolated V2 tests based on main after #863. Production V2 remains off.
Record each run against the exact commit and tree. Use PASS for a verified
expectation, FAIL for a reproduced deviation, HOLD for a blocked prerequisite
and NOT RUN for unexecuted cases. A fixture covers only its specific assertion.

## Screen scope and local checks

- Customer detail retains identity, summary, contacts and planning, then shows
  read-only visit groups before general job history. P-04/07/09 use job history
  rows, title links, native disclosure, ServoraListPagination, LoadingSkeleton,
  EmptyState and ResultState. No count or link survives a denied page. The
  server exposes visible cards, not a separate closure or decision timeline.
  An active cycle may have no visible current member on this page.
- Delivery detail retains the P-12 WheelDateTimeField and P-01 inline actions.
  The click instant is shared by all selected lines. A manual repeated minute
  needs an explicit occurrence. Existing canonical times do not require another save.
  P-14 lifecycle and server defaults stay unchanged.
- Run from web with Node 22. Use both Europe/Berlin and UTC for the time tests.
  Verify production CSS in the AppShell. Record role, fixture, commands, exit
  codes, browser and viewports alongside the screenshot hashes and source diff.

| Check | Expected | Observed | Status and evidence |
| --- | --- | --- | --- |
| Delivery | Both occurrences remain distinct and unchanged saves send no request | Second occurrence previously shifted one hour. Both single and batch paths preserve the minute | PASS · [delivery regression](../../../web/tests/job-detail-committed-refresh.test.tsx) |
| Cancellation | No false success after loss of authority or an unrelated receipt | Wrong organization rejected and explicit retry retains original payload | PASS · [drawer](../../../web/tests/rescue-003b-manager-recovery-form.test.tsx) and [transport](../../../web/tests/jobs-api.test.ts) |
| Customer visits | Only authorized links, distinct roots, active and ended groups, legacy and one-off states | Browser fixtures for staff and manager, missing reader hidden on real sessions | PASS · [customer regressions](../../../web/tests/crm-detail-screen.test.tsx) |
| Controlled reader | Same PG17 ledger, cookie authentication and role-scoped reads | Default endpoints absent. Two pages of exact IDs and links for staff and management | PASS · [local run](#controlled-v1-run) · [reader contract](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-customer-visit-history) |
| Test database access | Check the restricted runtime before and after the local restore | Role membership, meeting column grants, ledger privileges, function and trigger ownership, and three denied writes verified | PASS · [test profile](../../../web/scripts/eng-accept-access.mjs) |
| Historical pending 089 inventory | Verify the isolated ENG-B.1 catalog and active grants on source and restore, then check the fenced ACL separately | The original restore inherited PUBLIC access from CREATE DATABASE. The launcher now recreates only the required database grants. | PASS · [isolated PG17 coverage](../../../server/tests/platform-db-access-postgres.test.ts) |
| Historical 089 release check | Reject the pending schema under V12 | The augmented database failed the old inventory check as expected. This historical HOLD was superseded by catalog 090 | PASS · Negative control only |
| #862 isolated release profile | Verify the numbered 090 inventory and active V5b profile 3 | The published V13 verifier accepted the clean source and a disposable PG17 restore. The temporary FP-15 constraint caused the required inventory rejection | PASS · Isolated PG17 |
| Installed host | Check the actual installed marker, database identity, effective profile and role access | The release archive contains no installation state. Local role configuration cannot establish host readiness | HOLD · No host access or change |

## Controlled V1 run

Revision 4, 30 December 2026, [main 036b79e2](https://github.com/emrahozcelik/servora-med/commit/036b79e2ecc1f2d2082eed757c73ae00906ba732),
tree `c585b20655b5220b53ecc6d3e189a46778283123`,
[hosted CI #2442](https://github.com/emrahozcelik/servora-med/actions/runs/52679396912).
That CI result covers the base only. The local candidate includes a
[server change](../../../server/src/modules/job-cards/service.ts),
[receipt regressions](../../../server/tests/bring-forward-replay.test.ts) and
[separate creation regressions](../../../server/tests/job-card-crud-service.test.ts).
The release profile, registration defaults and typed writer remain unchanged.

Build server and web with Node 22. From a clean checkout without local .env
files, run [the PG17 launcher](../../../web/scripts/eng-accept-pg17.sh) with
`bash web/scripts/eng-accept-pg17.sh`. Put PostgreSQL 17 tools on PATH and
set `JCID_BROWSER_EXECUTABLE` to Chrome. The launcher requires Linux,
OpenSSL, installed dependencies and free loopback ports 55411, 55412 and 55419.
It prints a private evidence directory and disposes of its temporary cluster.
Keep logs, screenshot hashes and the runner diff together outside Git.

- Verified 089 V5b before installing the pending ledger as schema owner in
  PG17.12. Applied the ledger test grants from the platform suite. Checked
  effective read, cancellation and membership restrictions as non-superuser
  `eng_runtime`. The bootstrap account loads synthetic F4 data before the API starts.
  The [access checks](../../../web/scripts/eng-accept-access.mjs) also inspect
  column UPDATE, TRUNCATE, PUBLIC, cancellation execution and all seven
  pending trigger bindings. Three non-mutating write attempts returned 42501.
  The release inventory mismatch is expected in this test-only setup. It
  prevents claiming release readiness even though scoped reads work.
- [Browser and HTTP runner](../../../web/scripts/eng-accept-v1.mjs) uses
  real login, cookie authentication and password checks. Default API paths
  for the two reads, independent start and move returned 404. A test-only
  binding serves both reads, C1 move and V1 cancellation. Only the new
  fixture customer also has a direct V1 routine endpoint. Ordinary creation,
  assignment acceptance and START use the default server on the same database.
  Calendar and typed draft writes remain off. No identity headers
  or fabricated response bodies. Failure injection drops a network request,
  drops a response after commit and rejects a specific receipt in PG17.
- Staff saw 3 plans and 4 visits, management 4 plans and 5 visits.
  Unauthenticated reads returned 401. Missing and cross-organization
  customers each returned 200 with a private, uncached empty page and zero
  total. A mandatory password change blocked both reads and receipt replay. After V1 cancellation and replacement both saw the historical
  root and one active member. Replays preserved the chain. The active member
  moved from day 18 to 12 with both ledger entries valid.
- [Scope checks](../../../web/scripts/eng-accept-scope.mjs) compare both history
  pages with the authorized PG17 card IDs after fixture changes (9 staff,
  11 management). They also
  exercise customer switching with a delayed response and a contradictory
  creation record. The duplicate is removed before the dump.
- The original main returned the stored move receipt after manager demotion
  or deactivation between authentication and replay. The fix reads active
  identity, exact role, organization and card visibility in one current
  repeatable-read snapshot. Both same-cookie retries returned 403 without
  receipt fields or effects. Restoring authority allowed the original receipt.
- [Planning checks](../../../web/scripts/eng-accept-planning.mjs) compare
  three PG17 lateness reports using a future reporting clock. A separate
  synthetic incident confirms the positive result. Real acceptance and START
  requests use the database clock and the normal 30-minute tolerance.
- FP-03 uses two marked FOLLOW_UP roots, each continued by a V1 cancellation
  and replacement. Both active members have valid evidence and distinct cycle
  IDs. Under JOB-008 the displayed title supplies the purpose when no
  structured purpose exists. Each title exactly matches a different catalog
  SKU and name. The verification joins the catalog in the test. V1 stores
  no product foreign key on these follow-ups. Typed approval is outside this run.
- AK-03 exposed an ordinary POST /api/job-cards/ creating a second FOLLOW_UP
  at a different time (201). With the ledger installed, the ordinary writer
  now checks [verified open routines](../../../server/src/modules/job-cards/routine-start.ts)
  under the customer lock, including when the client uses the default API.
  The same request returns 409 with an empty conflict list. The check reuses
  JOB-008 normalization. It does not infer synonyms, infer legacy membership,
  or change the no-ledger behavior. The legacy V1 routine fixture is isolated
  from the product UI. No confirmation or reason field was added to that UI.
- FP-13 also exercises a separate dump copy with the active tip pointing
  back to the cancelled root. All triggers and constraints are installed at
  read time. Both readers and the move reject the inconsistent member. The
  12 table fingerprints stay unchanged. Recovery uses the clean restore.
- Chrome 159, built AppShell, both roles, 320×800, 390×844, 768×1024,
  1440×900, 200% root font size, reduced motion and 320×225 at DPR 4
  (400% reflow equivalent). The first eligible action measured at least 142×47
  CSS pixels. No document overflow. Native zoom remains untested.
- Component evidence for revisions, explicit decisions and preference
  semantics lives in [meeting details](../../../web/tests/meeting-details.test.tsx).
  It does not establish a live V2 round trip.
- [Ordinary creation checks](../../../server/tests/eng-routine-purpose-postgres.test.ts)
  reproduced both external findings before the fix. The 836 ledger rejected
  unrelated work and a current CUSTOMER_VISIT root admitted a duplicate.
  Ordinary checks now read verified plans independently of writer capability.
  Both roles, reversed order, distinct purposes and no-ledger compatibility
  passed. The separate independent-start writer still requires the full guard.
  The incoming CUSTOMER_VISIT decision is recorded in revision 9 below.
- All 503 server test files ran through the six CI partitions plus platform
  discovery. Initial results were 6,426 passed, 3 failed and 8 skipped.
  The isolated platform retry passed 61/61. The history test now checks a
  fixed Toronto gap and accounts for installed Nassau history. CRM performance,
  old web reader and synthetic DR opt-ins passed. Combined by file after retries,
  6,434 passed, 1 failed and 2 real R2 cases were skipped. See r4-summary.txt
  and r4-cases.txt in the local revision 4 archive.
- The dense 31-day intervention report exceeded 120 seconds even alone on
  default PG17.12. A separate diagnostic using jit=off passed 11/11 with
  the dense case at 9.269 seconds. The default result remains open. No
  production setting changed. Server build and the controlled V1 run passed.
  The previous unchanged web build passed 582 tests. Hosted CI is pending.

### Revision 5 · local report verification · 30 December 2026

The unmodified 036b79e2 report exceeded the 120 s dense test limit on
isolated PostgreSQL 17.12 (120.023 s). The revised query narrows recovery
checks to candidate openings and separates accepted proposals before
checking their report scope. The shared evidence validator still sees
duplicate openings. The added assertion requires one unverified offer
and zero decisions for duplicate evidence.

With default JIT and unchanged limits, 11/11 report tests passed. The
310/3,100-card test took 16.472 s and 19.761 s on two fresh clusters.
The 3,100-card EXPLAIN ANALYZE execution times were 3.073 s and 3.229 s.
The revision 4 full inventory above remains historical. Revision 5 has
targeted local coverage only. Combined acceptance and release remain open.

### Revisions 7 and 8 · main after #857 · 30 December 2026

[Main 415fc3cd](https://github.com/emrahozcelik/servora-med/commit/415fc3cde3de13de6e37c802d18263a5b7ebecd9)
passed [hosted CI](https://github.com/emrahozcelik/servora-med/actions/runs/52777045156).
Applying the remaining 15 files reproduced the R7 tree
`0b1119d389e71c3dab5cc9d05ef5b75ddba45e8f`. R7 had 6,437 server passes
and two real R2 skips, plus 5,198 web passes. Those results are historical.
The fresh local builds and 132-chunk budget passed. PG17.12 passed 234/234
in 13 files, including history, report, CRUD, routine and receipt regressions.
The dense case completed in 16.60 s with default JIT. This supersedes the
open report result above. Hosted CI and the release artifact cover main only.

R8 adds the [FP-16 interaction matrix](../../../web/scripts/eng-accept-modes.mjs)
and updates the runner and notes. Server and application sources match R7.
The isolated V1 run uses Chrome 159, real staff and manager sessions and
one accepted follow-up. Each role uses all seven modes. Every conflict
returns 409 with the selected time retained, error focused and 20 table
fingerprints unchanged. Correcting the time returns 200 with receipt focus,
one revision, one version increment, no sibling change and one plan on reload.
Staff retains the original acceptance. Manager sees the warning and removal
message and the job returns to NEW with no acceptance. The next manager
case begins with a fresh staff acceptance. The restored 12 tables match.
The evidence archive contains logs, screenshots, source patch and tree ID.
The 320×225 DPR 4 case measures reflow. See revision 9 for native Chrome zoom.

### Revision 9 · AK-03 decision and Chrome 400% · 30 December 2026

The owner confirmed that an ordinary CUSTOMER_VISIT at a different time must
respect the same verified purpose as FOLLOW_UP. Allow another purpose, subject
to existing scheduling checks. No extra confirmation, forced link or user
input. The [service](../../../server/src/modules/job-cards/service.ts) checks
the verified active member or routine root under the customer lock. Avoid
inferring a purpose from an unverified legacy plan. No change to ledger-free
installations, independent-start requirements or other work types.

Three regressions first reproduced the unintended create in the service,
836 schema fixture and current ledger. [PG17 scenarios](../../../server/tests/eng-routine-purpose-postgres.test.ts)
cover each incoming kind, normalization, both roles and the three schema
profiles. With the current ledger, both transactions wait on the same customer.
If the independent start wins, the ordinary command gets CUSTOMER_VISIT_DUPLICATE.
If the ordinary command wins, the independent review is stale. Both orders
leave exactly one card for that purpose.

[Chrome checks](../../../web/scripts/eng-accept-modes.mjs) use temporary
profiles and the 400% option in Chrome Appearance. The native case starts at
1280×900 DPR 1, verifies 320×225 DPR 4 with visual viewport scale 1 and
rechecks after reload. The browser surface is captured without a CSS clip.
For each move check the complete request, unique UUID, version and null cycle
of the routine root. Only the manager API receives the exact conflicting
card, assignee and interval. Both roles see the same plain-language error.
Verify the visible time and action label after reload, alongside the API.
The V1 move is covered. Typed, paired and legacy workflows need separate evidence.
The targeted PG17 run passed 272/272 tests in 14 files including customer
visit policy. R7 totals predate this service change.

### E1 and AK-03 after R9 · 30 December 2026

The [E1 decision](../2026-12-12-outcome-review-v3/decisions.md) must leave a
known conflict with management. R9 could pass a duplicate independent purpose
to staff and reject it only at APPLY. [Regression tests](../../../server/tests/outcome-review-postgres.test.ts)
use the controlled ledger and a real prior-cycle request. A conflicting
CONFIRM for a new visit now returns 409 without changing the pending review,
version, receipt or event history. A distinct purpose can be submitted on the
same review. An existing exact target still links without creating another card.

The final check remains under lock. When a conflict first appears after
CONFIRM, APPLY preserves the original offer, request and source plan. The
failed intent is consumed and the manager can return the review. The
[concurrency tests](../../../server/tests/eng-routine-purpose-postgres.test.ts)
also verify a single winner receipt, exact replay and no extra effects from
retrying either command. This local coverage does not certify a release.

### AK-03 · approval descendants · #858

For a verified active cycle, the recorded independent routine purpose takes
precedence. If the verified root has only a ROUTINE_START marker, compare
the stored title of that root within the same organization and customer.
This is the title on file at review time. It does not reconstruct an earlier
title or remove prefixes from child titles. Unmarked legacy jobs do not
establish an ordinary cross-date conflict. No historical rows are rewritten.

The [PG17 regression](../../../server/tests/helpers/eng-acceptance.ts) reproduced
a duplicate after real approval on both the previous and current ledger.
The root was named Race and the child was named Takip: Race. Both ordinary
kinds now reject the normalized root purpose, and approval replay preserves
the receipt. The current ledger also checks independent start and verifies
the purpose after the second approval and restore.

### V5b inventory after #859 · 31 December 2026

Historical fixture for catalog 089. The #862 launcher below uses numbered
migration 090 and the published V13 verifier.

Base [ce298ef4](https://github.com/emrahozcelik/servora-med/commit/ce298ef4ba8b2cbce72a25581647dafc8c3568cd),
tree `fdba4cd58f399e0d1b2effa1135c669e7ce5919c`. The [CI #2452 package](https://github.com/emrahozcelik/servora-med/actions/runs/52843949257)
contains catalog 089 and no platform marker or installed profile. Its database
files matched the local build. The isolated base explicitly uses V12 and
V5b profile version 2. This profile number does not enable the product writer.

The [controlled SQL](../../../server/pending/eng-b1.sql) adds five tables,
two views, six functions and seven triggers. It also changes meeting evidence.
The release verifier must reject this extended database. Keep its V12 inventory,
active and fenced reference values unchanged.

The [fixture verifier](../../../server/pending/eng-b1-access.mjs) checks the
selected PG17 ledger, namespace, extension, relation, column, constraint,
index, routine and trigger fields. It reuses the four-role, column and ACL
checks. The FP-15 constraint is allowed only on the source, with the exact
run-specific definition. The clean inventory must match after removal.
Its references come from fresh isolated 089 installations with the reviewed
pending SQL. The active reference uses the restricted fixture grants. The
fenced reference starts with the official fenced base and adds owner-only DDL.
Source and restored object definitions have distinct PG17 renderings. A
mapping error before hashing, a changed ACL and a changed schema have separate
failure codes. Never adopt a digest from a failed run to admit that database.

The launcher restores into existing databases. A dump without database
creation leaves the destination database ACL in place. Revoke PUBLIC access
and grant CONNECT to runtime and migrator on both disposable copies. Verify
the active profile on the source and copies. The platform regression tests
the fenced privilege set in a transaction on a separate restore. This does
not certify a host installation, publish a new catalog or perform BR7.

## Published V1 clients on main after #862 · 31 December 2026

[Main 5f1fc2d0](https://github.com/emrahozcelik/servora-med/commit/5f1fc2d0c29fb8ec5346b9621cbd222b8b908ef8),
tree `43f3a146c87d5b9093751873b41983c462ae8516`. Product binaries came from
GitHub Actions. The acceptance scripts are local changes. The ZIP size and
SHA-256, inner tar checksum, extracted files and numbered SQL were checked
against the artifact records and matching Git commits. No host installation
or persisted access profile was used.

| Release | Catalog | GitHub run | Artifact | Web → #862 | #862 web → this API | Same release |
| --- | --- | --- | --- | --- | --- | --- |
| #836 · `85e8a4ea` | 088 | [51817333907](https://github.com/emrahozcelik/servora-med/actions/runs/51817333907) | 17861623921 | PASS | PASS | PASS |
| #849 · `bf297f93` | 089 | [52380777648](https://github.com/emrahozcelik/servora-med/actions/runs/52380777648) | 18085484475 | PASS | PASS | PASS |
| #856 · `036b79e2` | 089 | [52679396912](https://github.com/emrahozcelik/servora-med/actions/runs/52679396912) | 18211203925 | PASS | PASS | PASS |
| #860 · `ce803e2c` | 089 | [52932561071](https://github.com/emrahozcelik/servora-med/actions/runs/52932561071) | 18318263343 | PASS | PASS | PASS |
| #861 · `c6994042` | 090 | [52962982565](https://github.com/emrahozcelik/servora-med/actions/runs/52962982565) | 18330004257 | PASS | PASS | PASS |
| #862 · `5f1fc2d0` | 090 | [52991720447](https://github.com/emrahozcelik/servora-med/actions/runs/52991720447) | 18342261904 | See control | See control | PASS |

The 16 unique pairs cover five client upgrades, five older clients against
the new API and six controls. Each API ran on a separate synthetic PG17
database with its own release catalog. Older controls used V5a. #862 used
V5b profile 3. Chrome 159 loaded the exact entry script in both authenticated
sessions. Staff used 1440×900 and management used 390×844 with touch emulation.
The same sessions continued across client changes on each API.

- Both roles read the legacy meeting and CRM account, then opened and refreshed
  the first and latest training cards. Foreign cards and disabled routes
  returned 404. No page error or HTTP 5xx was observed.
- Staff created a training card through the form. HTTP 201 added a single
  card with one schedule revision. Replaying its payload returned the same
  ID with unchanged card state, revision, activity and receipt counts.
- Against #862, each client also attempted CUSTOMER_VISIT and FOLLOW_UP at a
  different time for an existing verified purpose with case and whitespace
  changes. All 12 requests returned 409 with no conflict IDs. The rejection
  was visible. Card state and the measured counts stayed unchanged.
- The runner, browser scenario, database setup, archive verifier and release
  identities matched their pre-run SHA-256 values. Each pair has its own
  result and screenshot hashes. All 124 screenshots matched. Physical devices,
  assistive technology, WebKit and typed writer compatibility remain untested
  by this matrix.

## Controlled V1 restore on #862

Run the [PG17 launcher](../../../web/scripts/eng-accept-pg17.sh) from the
repository root with Node 22, PostgreSQL 17 utilities and Chrome. Install
the pinned test dependencies. Use the verified #862 server and web dist
directories and an absolute path to the extracted #836 web directory.
The launcher creates a private cluster and synthetic accounts. The
[legacy test](../../../web/scripts/eng-accept-restored-client.mjs) requires
the entire #836 static tree to match the published fingerprint. Omitting the
prior web path leaves that check NOT RUN.

```sh
ENG_PRIOR_WEB_ROOT=/path/to/836/web JCID_BROWSER_EXECUTABLE=/usr/bin/google-chrome \
  bash web/scripts/eng-accept-pg17.sh
```

The local runner used the #862 dist files directly. It provided controlled
V1 routes for the planning scenarios. The old browser test runs separately
against the default server on the clean restore, without those routes.
This is distinct from the packaged client/API matrix above.

The raw restore initially failed `PLATFORM_ACCESS_ACL_MISMATCH`. The loader
owned pgcrypto on the copy while the migration role owned it on the source.
A minimal PG17 reproduction failed with that difference. Creating the
extension under the migration owner on each empty copy before pg_restore
preserved ownership. The same V13 verifier passed without changed grants or
reference digests. No production restore procedure was modified.

The first #862 run on PostgreSQL 17.12 and Chrome 159 covered the following.
The expanded run below adds sale data to both restore comparisons.

- The official active profile passed on the clean source, on the source after
  removal of the exact fault constraint and on both restores. During fault
  injection V13 rejected the schema and the active ACL digest stayed fixed.
  Three unauthorized writes failed at each check.
- A corrupt current member with intact schema failed both scoped reads and
  the move without side effects. The clean restore matched 12 source table
  fingerprints, history, plans and the default repository card.
- Both roles opened and refreshed the active replacement card in #836.
  The two duplicate attempts from staff returned 409 with a visible error
  and no conflict IDs. All 14 measured tables stayed unchanged.
- For the routine root, both roles passed the seven AppShell modes and native
  400% Chrome zoom. A 1280×900 viewport measured 320×225 at DPR 4.
  The 16 moves include conflict, retry and refresh checks.

## V1 follow-up sources and linked sales · 31 December 2026

The same #862 artifacts ran against fresh synthetic PG17 databases with the
V2 writer off. Each [move](../../../web/scripts/eng-accept-modes.mjs) used
the controlled V1 routes in the [launcher](../../../web/scripts/eng-accept-v1.mjs).
The visit and sale lifecycle used the default API. The controlled manual
creation route accepted only the synthetic completed task's ID.

| Source | How the fixture acquired its identity | Staff | Manager |
| --- | --- | --- | --- |
| ROUTINE_ROOT | Marked V1 visit without a cycle | 8/8 | 8/8 |
| ACTIVE_MEMBER | Manager cancelled and rescheduled a root. Only the replacement could move | 8/8 | 8/8 |
| NON_ROUTINE | Manager created a manual follow-up. Its receipt identifies the single visit | 8/8 | 8/8 |
| UNKNOWN_LEGACY | Unmarked V1 follow-up without a cycle | 8/8 | 8/8 |
| HISTORICAL_MEMBER | Cancelled predecessor. Read-only disclosure tested separately | 8/8 reads | 8/8 reads |

The 64 moves used 320×800, 390×844, 768×1024, 200% text, 320×225 reflow,
reduced motion, 1440×900 and native Chrome 400% zoom. Each case checked
the source label, unique action, target, focus, role-specific collision
response, retained time, successful move and the refreshed plan. Only the
active member sent a cycle reference. The plan retained that reference.
Staff kept their acceptance. A manager move reset it. Other cards stayed
unchanged. An attempt to move the predecessor returned 409 for each role.
A separate browser run disclosed the prior card without a job write and
showed only the active card in open follow-ups.

The [linked sale test](../../../web/scripts/eng-accept-sale.mjs) created a
visit, started it and recorded the actual contact before creating the sale.
The initial visit was IN_PROGRESS and the staff member's sale was ACCEPTED.
After the card acknowledged its notifications, opening a decision dialog
left the measured state unchanged. The two versions advanced together
through submission, withdrawal, resubmission, revision, resume, submission
and approval. An outdated sale version returned 409 VERSION_CONFLICT
without effects. Successful retries returned their original responses.
Approval created one visit follow-up and one sale delivery with quantity
2.000. Moving the follow-up and replaying it preserved the completed pair,
delivery, lines, activities and schedule revisions.

Separate Chrome runs used the actual staff submit and manager approve
buttons in all eight modes. They checked both versions, the linked sale ID,
the delivery inputs, the refreshed records and replay of the browser payload.
No child existed at submission. The final approval produced two distinct
children. Withdrawal and revision were exercised over authenticated HTTP.
The supplementary browser and historical disclosure runners and their
screenshots are in the local evidence archive, outside the repository.

The expanded dump and restore matched 14 table fingerprints including the
sale details and lines. Both roles used the published #836 client to reopen
the active replacement and navigate from the visit to the linked sale.
The source visit link survived a reload. All 17 measured tables stayed
unchanged across these reads and the rejected duplicate requests.

These V1 results do not cover typed A/B/C decisions, simultaneous manager
decisions, a writer pause, a physical device or a production installation.

## WebKit and assistive technology · #862 · 31 December 2026

The [browser selector](../../../web/scripts/eng-accept-browser.mjs) defaults
to Chrome. To repeat the main WebKit run, use the same verified #862 server
and web distributions, the extracted #836 web directory, Node 22, PostgreSQL
17 tools and the installed Playwright WebKit browser with its Linux libraries.
Run from the repository root with the isolated V1 fixture.

```sh
ENG_ACCEPT_BROWSER=webkit ENG_PRIOR_WEB_ROOT=/path/to/836/web bash web/scripts/eng-accept-pg17.sh
```

WebKit uses seven modes. The 320×225 case checks CSS reflow. Only Chrome
runs the additional native 400% zoom case and CDP metrics. Neither engine's
simulated touch input establishes physical device support.

On the same #862 commit and tree, WebKit 26.0 passed 56/56 moves across
the four actionable sources, two roles and seven modes. Each move checked
the 409 conflict, retained time, 200 receipt and persisted version on reload.
The injected late failure left 20 table fingerprints unchanged. The clean
restore matched 14 tables. Both roles reopened the active replacement and
linked sale using the published #836 client on WebKit. Both duplicate kinds
returned 409 and all 17 measured tables stayed unchanged.

Supplementary WebKit 26.0 runs passed 14 read-only history cases and seven
paired sales on isolated PostgreSQL 17.12. Each sale used the real staff
submission and manager approval controls. Reload and exact replay passed
for both roles in all seven modes. Approval produced one delivery and one
separate follow-up. The supplementary runners and captures are in the local
evidence archive.

Orca 46.1 ran with Chrome 159.0.8154.112 under isolated X11 and D-Bus,
using AT-SPI and Turkish content. The checks read Orca speech output sent
to a private Speech Dispatcher with a silent audio sink. They measure the
announcements generated by Orca. Audio quality and unaided navigation
require separate human verification. Playwright set initial focus and
filled fields. Tab and Enter exercised plan selection and submission.

- Both roles passed six announcements each for the plan choice, heading,
  date field, submit action, conflict and receipt. The 409 kept the draft
  and state unchanged. The corrected time persisted after a 200 and reload.
- Linked sale actions passed seven announcements across both roles,
  including the sale link, delivery checkbox and final approval. Both
  commands passed reload and replay checks using Enter after scripted focus.
- Excluded runs include the initial 10/12 result, a run with competing
  windows and an interrupted sale. The completed single-window runs
  captured the staff form heading and the manager's named plan separately.

### Physical devices and human assistive technology · deferred

The product owner excluded this manual acceptance step from the current
V1 review. It supplies no pass evidence. Automated Orca results remain
visible separately from browser results.

No phone, tablet or touchscreen was attached. iOS Safari with VoiceOver,
Android Chrome with TalkBack and Windows with NVDA remain NOT RUN.
Use a fresh isolated V1 fixture with synthetic accounts and a private test
connection to the web preview. Keep the database and API on loopback.
Record the device, OS, browser, reader version, orientation and text size.

1. In each role use touch, then the screen reader, to choose the active
   replacement. Check that its predecessor is available only in history.
2. Use the device picker to select a conflicting time. Check the announcement,
   retained time, keyboard dismissal and visible focus. Correct the time,
   submit once and verify the receipt and the same card after reload.
3. Submit a linked sale and approve it in the other role. Check the sale
   link, delivery choice, 44×44 targets, dialog scrolling and focus return.
   Verify one delivery and one follow-up. Save redacted observations and
   close the fixture and private connection.

## Isolated V2 on the main baseline after #863

The local candidate includes the writer-pause fix on top of commit
`45ca3ad88771ecef1d087065b9090fc6c4ae8146`, tree
`40a461c3c5f42e4bd275d0c2635be1bc14b7ab65`. Only the disposable test
composition uses the ledger and snapshot-v1. The default server retains its
existing configuration. Production activation, deployment and protected
recovery are outside this run.

After building both packages on Node 22, use a clean checkout without
environment files, PostgreSQL 17 tools and Chrome. Reserve loopback ports
55411–55413 and 55419. The launcher initializes a fresh cluster, creates
synthetic accounts, verifies the numbered catalog and V5b profile 3, and
stops the cluster on exit. The V2 option allows six synthetic sign-ins
on the same loopback address. Without the option the launcher runs V1.

```bash
JCID_BROWSER_EXECUTABLE=/usr/bin/google-chrome bash web/scripts/eng-accept-pg17.sh --isolated-v2
```

The 1 January 2027 TRT run used Chrome 159, PG 17.12 and six authenticated accounts.
The tested V2 script had SHA-256
`233ec5be46ca8f78b4467ca64f5b5fb490f5012ac3028ddbdb7f5226b1f3d932`.
The browser used the built web application. Its API sessions also drove
the concurrent, paired and replay requests. Compare those results separately.

| Check | Observed in isolation |
| --- | --- |
| Manager review during a pause | Before the fix the dialog had zero decisions. After the fix both choices appeared with neither selected. The authorized review matched the active writer's snapshot. Staff saw no manager review. The staff form saved, reloaded and submitted the end request. A manager explicitly approved it in the paused UI. Reload showed completion. |
| Preference | G14, customer request, return to the suggestion, missing OTHER explanation rejected, explained change accepted. No customer confirmation appeared. The private receipt remained readable by the author during the pause. New draft, preview, preference and submission attempts were blocked. Completed draft and submission commands replayed. |
| Concurrent management | A separate row lock and PG blocking chain established overlapping decisions by two managers. One 200, one 409, one resolution and one successor. Repeating either key produced no additional effects across 27 tables. |
| Moved visits | Two independent customers exercised both branches. An already accepted active member moved, started and continued with one successor on the same cycle. Moving its successor into the earlier visit was rejected with no effects. For the other customer the UI submitted and ended a moved member. Move and approval replays left the closed cycle empty. Both roles refreshed both plan lists. |
| Same purpose | After typed approval, another normalized routine start and both roles' FOLLOW_UP and CUSTOMER_VISIT attempts at a different time were rejected. A different-purpose visit succeeded and replayed without changing the active cycle. |
| Revision and sale | The pair resumed with its original summary and declaration. The obsolete approval left exactly two FAILED intents with matching reservation, request hash and failure code. No other rows changed. Repeating the rejected key had no effects. Approval of the resubmission created one delivery and one rescheduled follow-up. A and B were equal and C differed. |
| Rollback and restore | A targeted late receipt failure rolled back across 27 tables. V13 rejected the temporary fault constraint. After removing it, a fresh restore matched all 27 table digests, the V13 profile, meeting history and visit-cycle checks. |

The V2 run covers one desktop viewport. Manual devices and assistive
technology remain deferred. The Orca exception for #863 supplies no V2
pass evidence. Published-client results still describe V1.

## ENG-RUNTIME · normal server entry

The [V2 runner](../../../web/scripts/eng-accept-v2.mjs) uses three compiled
API entries. Build both packages with Node 22 in a clean checkout without
environment files. Reserve loopback ports 55411–55416 and 55419. With PG17
tools, lsof and Chrome available, run
`bash web/scripts/eng-accept-pg17.sh --isolated-v2`. The launcher isolates
the environment and checks listener ownership. One entry runs unmarked.
The other two share a real operator decision and substitute the installed
release lookup. [Group B](#group-b-local-run) also controls one approval
clock sample. The host record, marker, release SHA and artifact
digest are synthetic. Startup verifies the actual restricted database
connection, profile, catalog, guard and grants.

Check pre-activation classic submissions with and without a sale, origin
absence, cross-process changes, stale admission and role loss, rejection of
new typed submissions during pause, completion and replay of an existing
submission, inventory fault rejection and isolated restore. These tests
do not close mixed-client, host, BR5 or BR7 acceptance.

## Group A local run

Base [main after #865](https://github.com/emrahozcelik/servora-med/commit/5ce10371f9f14b43a9c0155abd1ec6bf639350e9).
Test tree before this note `343ebeb06956acb8928d45f660de17848f95e324`.
Local run `eng-evidence.9EVhGgrz` used Chrome 159.0.8154.113 and isolated PG17.
Repeat the [compiled-entry run](#eng-runtime--normal-server-entry) with the
[Group A checks](../../../web/scripts/eng-accept-v2.mjs#L554-L713).
The main CI package remains unmarked. Only the local fixture provides
synthetic installed release identity.

- FP-02. Staff and manager each attempted TRAINING, PRODUCT_DEMO and
  CUSTOMER_VISIT on the same active member. All six requests returned
  400 INCOMPATIBLE_FOLLOW_UP_TYPE. Both requests with a different customer
  returned 409. All 27 table fingerprints stayed unchanged. The manager
  chose “Ayrı iş oluştur” in Chrome for the same customer. An independent
  TRAINING card was created, replayed, accepted, started and approved.
  The original plan list stayed equal. The supported FOLLOW_UP move kept
  the member and cycle IDs. Approval advanced the cycle by one version
  and created exactly one successor, including after replay.
- FP-14. A PHONE draft failed submission with 400 MEETING_NOT_READY and
  produced no submission or child. Explicit G0 training completion left
  no cycle or child. On the active member a preview without intent could
  not submit. Changing a confirmed plan to NO_ADDITIONAL_FOLLOW_UP removed
  its preview and confirmation. An attempted end returned 409 with only
  one failed approval reservation. Continuing created one successor. On a
  different cycle, approving a staff end request left ENDED, a null tip and
  zero successors on replay and refresh. The restored copy matched 27
  business tables, operator state and audit, including paused version 34.

FP-14 recheck on `2bef88be0d88b3e9a9abd9f84d41c511ed5cb1db` with test
tree `c594f9b76a2a38734c019c1d64b5b073bc73fc18` before this note passed
in local run `eng-evidence.2MZ4FQ8y` (Chrome 159.0.8154.113 and PG17).
Only `followUpIntent` changed in the draft. Both PATCH responses retained
the original `meetingAt`. Confirmation changed from true to false and
the preview cleared.

## Group B local run

Base [main after #866](https://github.com/emrahozcelik/servora-med/commit/6330724c60f5851ff1951e0cc24900fd91e5ec16).
Test tree before this note `e3fea354c62de8342a91f291d271c9cdadaeff29`. Local run `eng-evidence.PBw2083w`
used Chrome 159.0.8154.113 and PG17. Repeat the
[compiled-entry run](#eng-runtime--normal-server-entry).

- [FP-07/08](../../../web/scripts/eng-accept-v2.mjs#L320). A CUSTOMER_REQUEST
  preference rotated the context ID immediately and did not confirm an
  appointment. Explicit confirmation at that
  same instant fixed the plan and blocked flexible preview. Removing it
  restored access to the stored preference. Reusing the old context failed
  with 409 without changing the preference.
- [FP-07/10](../../../web/scripts/eng-accept-v2.mjs#L720). Staff saved a
  held G14 meeting in Chrome. Moving the time required a reason and OTHER
  required text. Returning to the suggestion cleared both. Staff confirmed,
  reloaded and submitted without retyping the summary. Zero children before
  approval, exactly one after approval and replay.
- [AK-05](../../../web/scripts/eng-accept-v2.mjs#L880). Resume retained the
  original declaration and preference. Chrome showed just the changed
  summary with both values. The browser form showed the prior time,
  reason and explanation. Staff saved all three unchanged with the new
  context before resubmitting.
- [FP-09 and AK-06](../../../web/scripts/eng-accept-v2.mjs#L920). Admin
  offboarding changed the proposed assignee between submission A and review B.
  Each manager saw the linked sale without a preselected decision. Chrome
  checked the former staff member’s post-offboarding display name and time
  under A, the replacement’s name and time under B, and the replacement’s
  name and changed time in preview C. Both managers reopened the committed
  C plan in fresh tabs. The [test clock](../../../web/scripts/eng-accept-runtime.mjs)
  advances the PostgreSQL reservation sample by 18 days for one synthetic
  approval ID only. Both failed reservation timestamps fell within the
  measured database window plus 18 days. HTTP 400 explicitly required a
  future time for the now past human selection. At normal
  time a separate calendar blocker produced 409. Neither created a child.
  The manager chose a different time C in Chrome. Approval and replay left
  one delivery and one follow-up. The original preference, reason and empty
  customer confirmation survived. The reassigned staff member saw the
  original and final times and the assignee change on a fresh read.
- [AK-06 fixed appointment](../../../web/scripts/eng-accept-v2.mjs#L1133).
  A separate synthetic employee submitted an explicitly confirmed T. The
  manager saw the promise and a warning when choosing U. After approval the
  submission and both role reads retained T. The only child was scheduled
  at U. Staff saw T as confirmed, U as planned and a warning that U lacked
  confirmation. The isolated V2 launcher allows ten logins for the ten
  synthetic accounts on loopback.

The restored copy matched 27 business tables, operator state and audit,
including paused version 40. Host and release identity remain synthetic.
Mixed-client, full UI mode, operational rehearsal and production gates remain open.

## End-to-end acceptance

For each open row add observed IDs or redacted before/after effects and a link
to its run. Keep the same authenticated candidate across scenarios. A previous
server test or a browser stub cannot close an end-to-end row.

| Scenario | Expected | Observed | Status |
| --- | --- | --- | --- |
| FP-01a | Move the same job, preserve one reservation, retire prior reminders, lateness and adverse metrics | Day 20 → 15 on the same job. Old slot empty, one new slot. Stale reminder and lateness tick had no effects across 20 tables. Organization, manager and own reports counted 0 at the old date and 1 on the control date | PASS |
| FP-01b | Complete and approve, replay and refresh. One successor in the same cycle or zero after end. No resurrection | [Isolated V2](#isolated-v2-on-the-main-baseline-after-863) moved both active members. One successor after continuation, zero after end. Replays and both role reads preserved the results | PASS |
| FP-01c | Abort, conflict and lost response separately. Keep the plan or resolve by receipt | Cancel and occupied time kept all effects. Dropped success replayed the same body, key and receipt | PASS |
| FP-02 | Preserve supported kind and scope transitions. Offer separate work for incompatible intent | [Group A](#group-a-local-run) rejected incompatible kinds and customer changes. Separate training completed without changing the plan. Same-cycle continuation created one successor | PASS |
| FP-03 | Explicitly select one authorized purpose without changing another | Two authorized active cycles. Cross-cycle request rejected. Explicit browser selection moved the later plan 48 → 45. Day 46, its offer, revisions, notes, activity and cycle stayed identical | PASS |
| FP-04 | Keep unrelated delivery, training and product work independent | Training in Chrome, delivery and demo over HTTP. One new card across retries. Exact decimal quantity and all unrelated job rows unchanged | PASS |
| FP-05 | Distinguish self-service, another assignee and invalid offers | Owner succeeded, foreign assignee 404, expired offer 409. Demotion and deactivation denied the stored receipt with 403. Authorized retry unchanged | PASS |
| FP-06 | Cancel or change customer without mutation, draft or receipt leakage | Cancel had no effects. A delayed read and a committed move with its response held across page navigation left no selection, draft or receipt on the other customer. Exact retry returned the original receipt | PASS |
| FP-07 | Keep, change, explain OTHER, restore or invalidate suggested times | [Group B](#group-b-local-run) G14, listed reason, OTHER text, return to suggestion and rejection of an invalidated context passed | PASS |
| FP-08 | Distinguish preference from confirmed appointment even at equal times | [Group B](#group-b-local-run) Only explicit confirmation fixed the same instant as the customer-request preference | PASS |
| FP-09 | Preserve preference and reason through late, past or occupied plan review | [Group B](#group-b-local-run) Past and occupied human times refused. Staff saw the final difference. Original preference and reason retained | PASS |
| FP-10 | Create one child on approval only, with no repeated data entry | [Group B](#group-b-local-run) Staff continued in Chrome after reload. Zero children before approval, one after approval and replay | PASS |
| FP-11 | Race two keys. Preserve the winning receipt and reject stale retries without extra effects | Two overlapping PG transactions. Only the winning receipt persisted. The losing key was re-evaluated and returned 409 immediately and after a later update. Original winner receipt preserved | PASS |
| FP-12 | Recheck start, reassignment, expiry and version without retargeting | Started 409, reassigned 404, expired 409. Staff draft preserved after conflict. Early START rejected, acceptance retained on move, stale START rejected, current START succeeded in the new window | PASS |
| FP-13 | Distinguish failed, empty and unactionable reads, Calendar off with Core checks, unknown legacy and corrupt modern data | Read failure and retry, empty and expired lists, Calendar-off collision and legacy identity verified. Contradictory origin and inconsistent active member blocked both reads and move. Clean restore matched | PASS |
| FP-14 | Exercise D03 continuation, no extra visit, end, training and phone decisions | [Group A](#group-a-local-run) distinguished preview, no extra visit, continuation, accepted end, training and unsupported phone intent | PASS |
| FP-15 | Force late failure and verify rollback of jobs, ledger, reservation and receipts. Restore and verify old client behavior | V1 PASS. Late fault rolled back across 20 tables. Expanded restore matched 14 tables and scoped reads. Both #836 roles read the active child and the linked sale. Isolated V2 rollback and clean restore passed across 27 tables. Published client behavior on typed records remains open | HOLD |
| FP-16 | Both roles and seven modes with real commands, refresh, errors and focus | V1 Chrome and WebKit respectively passed 64/64 and 56/56 moves, 16/16 and 14/14 history reads, and 8/8 and 7/7 paired sales. Orca captured 12 move and 7 sale announcements. V2 desktop form and manager decision exercised. Other typed modes remain open. Physical devices and assistive technology deferred | HOLD |
| AK-03 | Resolve same-purpose conflicts without duplicating an existing obligation | Local V1 passed for both incoming FOLLOW_UP and CUSTOMER_VISIT, both race orders, hidden plans and distinct-purpose replay. Published V1 staff submissions on #862 passed 12/12. Both duplicate kinds also rejected on the #836 restored V1 chain. V2 active-member duplicates and separate purpose passed. Published typed clients remain open | HOLD |
| AK-05 | Highlight changed fields, preserve drafts and reuse recorded context | [Group B](#group-b-local-run) Paired revision retained the declaration and prior choice. Chrome highlighted only the changed summary with both values | PASS |
| AK-06 | Verify A/B/C, paired sale, two managers, no preselection or fabricated confirmation | [Group B](#group-b-local-run) Both managers verified A/B, previewed C and reopened C. Paired approval created one delivery and one follow-up. Separate T → U approval preserved T and warned both roles that U was unconfirmed | PASS |
| Compatibility | Published old and new readers and writers in both directions. Read and finish open typed records during writer pause. Check PM/V3, reports, linked sales and restore | PM, V3, reports and sales regressions passed, including d5ae4c7 V6 reads. [Published V1 pairs](#published-v1-clients-on-main-after-862--31-december-2026) passed 16/16. During an isolated pause, typed review, completion and receipt reads passed. Published mixed V2 clients remain open | HOLD |

## Reproduce the independent V1 browser checks

The **ENG V1 acceptance** PR workflow is separate from the normal CI and the
main release package. It runs on relevant test, web and server changes. Each
of its three jobs builds the PR checkout, starts its own loopback PostgreSQL
17, and signs in only with randomly generated synthetic F4 credentials. V2
production bindings, deployment and physical devices are not part of the job.

After building the locked `server` and `web` packages, run one lane from the
repository root (one at a time; the fixture refuses occupied ports):

```sh
bash ops/ci/eng-accept-v1.sh chrome
bash ops/ci/eng-accept-v1.sh webkit
bash ops/ci/eng-accept-v1.sh orca
```

Chrome uses the installed full Google Chrome, including its native 400% zoom
setting. WebKit uses the Playwright version in the web lockfile and seven
viewport/media modes. Both require the PostgreSQL 17 server and client tools
on PATH. The Orca job also requires Orca, Speech Dispatcher with espeak-ng,
Xvfb, D-Bus/AT-SPI, and the tr_TR.UTF-8 locale. It creates a private desktop,
speech socket and profile; it retains only allowlisted announcement markers,
not transcripts. Staff move, Manager move and paired sale each get one first
attempt in an independent private display, bus, fresh database and browser
profile. Each move keeps its one authenticated foreground window throughout;
the manager's supporting staff setup signs in separately and headlessly.
Each attempt has five minutes plus 30 seconds of termination grace. The
runner proceeds to the next independent case after a failure and preserves
the original failure.
The paired-sale reload must show the saved status in the heading and no old
submit/approve action. Failure diagnostics distinguish AT-SPI focus gains
logged by Orca, speech prefixes, parsed utterances and matched semantic
markers. A zero parsed count alone cannot establish silence. No utterances
are exported. A label and a separate role
cannot substitute for the same-event match. The move heading must be announced as a level-two heading
and the identically labeled submit control as a button. It cannot certify audio quality or a person's experience.

| Lane | Required evidence from this run |
| --- | --- |
| Chrome | 64 unique moves, 16 read-only history cases, 8 paired-sale mode scenarios × 2 role decisions = 16 actions; 20-table rollback and 14-table restore |
| WebKit | 56 unique moves, 14 read-only history cases, 7 paired-sale mode scenarios × 2 role decisions = 14 actions; the same rollback and restore |
| Orca + Chrome | 12 generated move announcements and 7 generated paired-sale announcements, bound to actual commands and outcomes |

The browser lanes use a fresh database for each supplementary suite/mode. A
missing, duplicated or skipped case fails the inventory. Only case summaries
leave the job; no screenshots, DB dumps, transcripts or raw application logs
are uploaded. The published #836 client/recovery pairing remains **local
evidence only** (it is deliberately not downloaded by this workflow).

The [first hosted run](https://github.com/emrahozcelik/servora-med/actions/runs/53024429550)
on `d58d340d` passed Chrome and WebKit. Orca failed on the manager's form
heading before the sale test. On `6f583a24` the independent local staff and
sale cases passed, but the manager heading still lacked a parsed announcement.
The neutral control also failed to establish reliable speech measurement.
The cause remains undetermined. Earlier local passes cannot supersede this
failure.

## Remaining gates in order

1. Recheck the candidate hash, independent review and hosted CI after any change.
   Verify the official package digest before any protected rehearsal.
2. Complete the remaining typed cases only in fresh isolated fixtures.
   Use real authenticated sessions. Capture production CSS, 320×800, 390×844,
   768×1024, 1440×900, 200% text, calibrated 400% zoom and reduced motion.
   Check 44×44 targets, focus, keyboard, touch and real command effects.
3. After acceptance, rehearse BR5 on the exact official package in protected
   isolation. Cover deploy, hotfix, backup and restore, pre-migration abort,
   forward recovery, permitted rollback, reboot and reseal. BR7 requires
   format 2 and legacy format 1 reader coverage and a separate real R2 restore
   with dedicated isolated credentials and mandatory phases. Both remain NOT RUN.
4. Confirm baseline, exact release, effective V5b ACL and profile. Obtain separate
   product owner and operations approval before activation or deployment.
