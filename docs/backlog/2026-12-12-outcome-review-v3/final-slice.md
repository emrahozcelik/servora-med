# V3 implementation and verification update

Local results supplement [the earlier implementation report](implementation.md). The release hold recorded here applied to this test snapshot. See the [current runtime procedure](runtime.md). The [field evidence review](field-evidence-review.md) identifies an additional release gate. Passing the ordinary approval step below reproduces the missing verification requirement.

## Scope

- The E1 historical test accepts descriptive revisions backed by a continuous assignment and a single causal reset. It rejects broken lineage, an ambiguous appointment or an invented acceptance. Expiry is an explicit persistent manager action. It invalidates the earlier decision while retaining occupancy. A fresh approval may atomically release the old slot with a reason and create the next valid generation. Only APPROVE creates a mandatory follow-up. Existing plans must remain resolvable after feature shutdown.
- The first historical timestamp and the evidence chain remain intact. Actual delivery or meeting times can be corrected through permitted revision paths with new events and the original temporal bounds. Pre-existing compatible sale records are retained. A duplicate sale attempt is tested separately.
- Offboarding binds the open review to the plan and supersedes old ownership in the same transaction. Applied ownership, stale assignments, ambiguous work and crossed deadlines fail closed. A new assignee cannot make the former assignee's declaration.
- The local browser runner uses a real Fastify server, PostgreSQL, a built web bundle, Playwright Chromium and issued synthetic session cookies. It does not test interactive login. In a prepared isolated loopback test environment, set `OUTCOME_BROWSER_DIR` to a new evidence directory and optionally `OUTCOME_OLD_WEB` to the built d5ae4c7 web tree. Run the server test `tests/outcome-review-postgres.test.ts` filtered to `real outcome HTTP sessions`. No production identity is required.

## Acceptance and limitations

| Scope | Local evidence |
|---|---|
| T1, T2, E1, S1, G1 through G6 | Ten distinct cards completed through real web actions with role changes and no START. Each notification checked through the API once, including the manager approval request and staff completion. E1 calendar count changed from one to zero on explicit release. The browser path uses eligible synthetic cases. No inference about actual delivery or real appointments. External push delivery remains unverified. |
| Mixed versions | 34 reads from the still-open d5ae4c7 client against the real API across initial, requested where applicable, applied and completed states. Separate two-tab fixture replay verified five flag and data phases. The PostgreSQL suite also exercises the old reader against the current API. No claim of an in-place production flag transition. |
| PostgreSQL and access | 87 tests across outcomes, offboarding and restore, plus 19 platform checks. The E1 expiry case was separately repeated with admission off. Original broad runs were not repeated. |
| MF-01 through MF-03 | Connected workflow browser interactions, proposal, absent suggestion, decision-specific controls and focus. Five focused web suites passed 107 tests. |
| MF-04 through MF-09 | Eight related PostgreSQL suites passed 70 tests covering assignment recovery, neutral and linked closure, evidence, notices, proposal handling, linked sales and follow-up. These counts overlap earlier broad acceptance. The new independent verification rule is pending. |
| MF-10 | Stale and unknown outcomes and canonical refresh covered by focused web suites. The browser runner follows the accepted UI-010 in-place refresh, retains compatible selections and checks the new request version. |
| MF-11 and MF-12 | Seven AppShell modes, 143 legacy workflow captures with no runner issues, A comparison and 91 V3 fixture views. The latter exercised focus, document and form overflow and target dimensions. The 1px hidden wheel value proxy has aria-hidden and negative tabindex. The visible wheel trigger is the interactive target. No assertion of full assistive technology coverage. |
| MF-13 | Tenant, role and module checks in focused suites, synthetic application sessions and prior characterization. The browser run enabled Calendar. It does not establish every production module combination. |
| MF-14 | Pending independent disposition, exact-head hosted CI and final evidence sign-off. No release acceptance claimed. |
| Location baseline | 27 selected tests passed with the current PM and location contract. K01 through K16 are proposed controls. They have not passed as implementation tests. |
| R4 | See [retired offline procedure](https://github.com/emrahozcelik/servora-med/blob/948de17104b4bd6d1d442e49aea8a560d0f8bea6/ops/recovery-tools/README.md#outcome-review). The unmodified wrapper passed enable and disable in an isolated Linux root container. Two instrumented runs tested 25 process deaths per direction each, including repeated common boundaries. The service manager was simulated. No reboot, power loss, real systemd or production host was exercised. |

All fixtures are synthetic. Keep raw archives, session material, machine configuration and acceptance images out of the release and public artifacts. The current branch is a local candidate. No new hosted run is implied.

### Independent review follow-up · maintenance

The isolated read-only reviewer identified a mutable preflight dependency and an admission window for timers. The archive now includes the preflight, and the independently authorized writer quarantine must exist before the final observation. Inactive timer, inactive writers, empty control groups, absence of the prior PID, approved writer-set digest and external detached process checks are required. Offline closure is replayable after either unlink. Tests cover a missing live preflight during resume, stale evidence, remaining process, active timer, control group, non-prefix drift and closure retries.

Additional checks enforce candidate size, profile validity, all four overlay reads, CAS immediately before rename and read-only visibility during maintenance. No automatic rollback or unrestricted restoration is authorized. A non-prefix or failed verification remains blocked for separate reconciliation. Only hosts positively confirmed free of special metadata and additional writers are supported. Systemd, metadata, complete inventory and health observations still require independent operator verification. Local changes after the review have not received a second external sign-off.

### Independent review follow-up · job lifecycle

The read-only application review identified the disabled-feature expiry lockout. The corrected path resolves an existing E1 reservation without granting new admissions. A focused PostgreSQL test confirms durable expiry and exact replay with admission disabled.

The ordinary editing capabilities include REVISION_REQUESTED. The correction guard now honors that stage as well as IN_PROGRESS after resume. Both meeting and delivery tests verify denial outside the original range, denial of a manager rewriting the operator's historical declaration, stale-version refusal and two successive corrections retaining the original evidence. Staff ownership of a historical declaration is deliberate. The normal manager may request revision.

The single-line PATCH endpoint increments the job version per accepted change. A two-item PostgreSQL case verifies distinct versions in one revision and safe stale retry with no duplicate event. The offboarding key fits the VARCHAR(255) column of processed_actions. The stored supersession and replay were verified again. These four focused cases passed after source review. No independent sign-off on the subsequent edits is claimed.
