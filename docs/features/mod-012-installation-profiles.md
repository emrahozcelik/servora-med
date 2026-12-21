# MOD-012 · Installation profiles and module dependencies

**21 Aralık 2026 · Ürün sahibi kararı.** OPNEX tek abonelikle sunulur.
İşletme modül başına ücret ödemez. Kullanmadığı süreç için görev, eksik
kayıt, uyarı veya performans kaybı oluşmaz. Önceden başlamış işler güvenle
sonuçlandırılabilir. ENG kendi sırasında ilerler.

[Accepted direction](../../DECISIONS.md#mod-012--installation-profiles-and-module-dependencies) ·
[Architecture](../../SERVORA_MED_ARCHITECTURE_PLAN.md#13-configurability-boundary) ·
[Delivery order](../../SERVORA_MED_MVP_SLICES.md#mod-012-planning-order) ·
[Catalog](../product/module-catalog.md)

**Status.** This is the planning contract. It describes target behavior and
acceptance criteria. It does not report a deployed profile system or passing
scenario tests. A separate implementation decision is required for each slice.

## Start with one sale

A distributor uses OPNEX for visits, sales, delivery and follow-up. Its ERP owns
stock, it provides no maintenance and it does not use Preliminary Accounting.
A rep takes 10 units and hands over 6. Record 6 delivered. The other 4 do not
automatically become a second customer order. No OPNEX stock posting, device
registration, invoice or collection is required. Normal approval, evidence and
applicable follow-up continue. Any physical return belongs to the stock authority.

Now enable Maintenance and sell a dental unit and gloves on one order. Evaluate
each line. Installation or service may apply to the unit when the transaction
calls for it. Gloves create no service requirement. Lot control, if applicable,
belongs to the selected inventory authority. Neither a module switch nor a
serviceable product alone orders work.

## What exists today

Repository baseline `a3df25979ad7fa938403452b7213d572fae288b7`. Review the current head again before implementation.

- [Registry](../../server/src/modules/installation-modules/registry.ts) and
  [Overview pilot](operator-module-pilot.md) establish installation state,
  operator scope, versioned changes and audit. [Messaging](messaging-module-registry.md)
  is the other operator example. Historical PM/V3 keys are excluded from operator
  control. See the [MOD-011 transition](../operations/mod-011-core-admission.md).
- [Job occupancy](../../server/src/modules/job-cards/occupancy.ts) remains in
  Core even with Calendar off. Calendar contributes active manual entries only
  while enabled. Follow SCH-001 for slot search and conflicts.
- The existing registry is deliberately small. It does not implement all 14
  choices, a dependency graph, provider selection or automatic worker hooks.
  The following three documents are planning inputs on separate PRs.

| Reviewed proposal | Boundary to keep | Question for steps 1–2 |
|---|---|---|
| [#515 · ACC-A](https://github.com/emrahozcelik/servora-med/blob/7b20ff795a75219a8bd9f1c337d486ffaa3c991b/docs/backlog/2026-11-26-accounting-module-research/08-acc-a-implementation-contract.md) | Default off. Financial access requires a personal grant. An external invoice reference alone proves no payment. | Which records use a manual reference, who can link it and which system owns the balance? |
| [#516 · Maintenance](https://github.com/emrahozcelik/servora-med/blob/74347fc2f9ac4328e403059a562edc4a6aff2ae2/docs/backlog/2026-11-26-maintenance-module-research/07-owner-approved-product-direction.md) | Default off. Device → case → one or more visits. Part-use evidence survives without a Warehouse posting. | Which existing visit actions and evidence remain accessible on shutdown or unreadable state? |
| [#517 · WH-A](https://github.com/emrahozcelik/servora-med/blob/ddf26e32bc1c4d8b9cc6fcc01cd48815bb8ae8e7/docs/backlog/2026-11-26-warehouse-module-research/07-wh-a-implementation-contract.md) | Default off. Opening counts, receipts, transfers and corrections have their own authority and readiness. | How are location counts reconciled after downtime or a change in stock authority? |

## Permanent Overview transition

**21 Aralık 2026 · Genel Bakış kalıcı giriş ekranıdır.** İşletme
Genel Bakış'ı kapatamaz. Hangi kartların gösterileceğini etkin süreçler,
rol ve kişisel erişim belirler. Bu karar [eski operatör pilotunun](operator-module-pilot.md)
ürün hedefini değiştirir. Mevcut sürümde anahtar hâlâ bulunur.

1. **Inventory.** Trace the registry, legacy seed, capability response, operator
   reads and writes, navigation, default route, API gates and restore cases.
   Record ON, OFF, absent and unreadable installations. Preserve the original
   evidence, including [switch tests](../../web/tests/overview-module-switch.test.tsx).
2. **Transition design.** Specify version compatibility and rollback first.
   Coordinate panel removal with rejection of stale toggle commands and the
   new route and capability behavior. Preserve historical keys and audit.
   Do not delete rows, force a flag, change host configuration or relax auth.
   An unreadable source cannot authorize a summary or become a zero count.
3. **Acceptance after separate implementation approval.** Test fresh, formerly
   OFF and ON installs, restore, older clients, direct requests, refresh, logout
   and role changes. Show a usable home even with no optional areas or a failed
   summary. Preserve authorized deep links and direct work routes. A staff
   member sees their next task. A manager sees permitted pending decisions.
   Test T08 and T09 on mobile and desktop. Keep mandatory work reachable if
   optional personalization is introduced later.

**Agent handoff.** Carry the revised Overview row into step 2 alongside
#515–517. Reconcile previous evidence against the target before coding.
Report current behavior, gaps, rollback risks, exact revision and evidence.
No replacement flag, new generic engine or R4 product activation.

## Evaluate each linked action

| Business choice | Consequence |
|---|---|
| Kullanılmıyor · unused | No new module-only work, mandatory form, action, counter, reminder or reporting denominator. Preserve existing obligations under the owning contract. |
| OPNEX yönetiyor · managed here | The owning area enforces its prerequisites. Enabling it establishes neither stock readiness nor personal permission, contract eligibility or customer confirmation. |
| Harici sistem yönetiyor · external authority | Declare the authoritative record and system, particularly for stock and finance. Allow manual references where specified. Automated exchange needs its own provider, direction and reliability contract. Never duplicate a balance or posting. |

These are business choices. A three-valued database field or universal third
operator switch is **undecided**. Preserve operator and company-admin separation.
An unavailable connector is not evidence that a process is disabled.

1. **Installation.** Identify the process, data authority, actual availability,
   prerequisites and permitted role. If state is unreadable, stop dependent
   writes safely and keep unrelated Core operations available. Preserve the
   distinction between a known disabled route and a state-read failure.
2. **Product or service.** Check installation, service, serial, lot and warranty
   applicability for each line. Missing legacy facts need explicit resolution.
   Never infer applicability for every item in an order.
3. **Transaction.** Inspect actual quantities, outcome, evidence, assignment
   and existing work with the same purpose. Show an applicable follow-up
   before offering another card. Preserve its identity and the authorized
   confirmation path. Recheck eligibility, role, ownership and version on the
   server when committing an effect, retrying or sending a queued message.

Apply the same rules to forms, deep links, APIs, jobs, worker claims, delivery,
intervention lists, summaries, reports and exports. Explain a missing required
dependency to an authorized user. Never reveal restricted records through a
counter. Exclude inapplicable obligations from denominators. Show an unavailable
source separately from an observed zero. Retain period-specific history.

## Area dependency matrix

The 14 evidence rows cover one permanent home and 13 profile areas. For each
optional area, enabling requires an explicit supported configuration, its listed inputs and
the caller's current permissions. Off stops new area-specific work. Retain
authorized historical evidence, audit and recovery coverage across all rows.
External ownership is proposed for stock and finance. No other external writer
is assumed.

| Area and owner | Required input or real prerequisite | Off, open work and return | Checks |
|---|---|---|---|
| Customer 2.0 · CRM | Customer identity and authorized service point | Stop advanced portfolio demands. Keep references, visits and follow-up. Revalidate access on return. | T01, T02 |
| Product Catalog · Products | Stable product identity and captured line data | Keep required base selection and history. Avoid new optional fields. Recheck applicability prospectively. | T03 |
| Visits and Sales · JobCard and sales | Actual outcome, eligible customer and actor | Stop new optional flows. Finish existing cards with required evidence. Preserve approved outcomes. | T01, T08 |
| Delivery · delivery domain | Actual handoff need, assignment and delivered quantity | No new expectation while off. Reconcile pending deliveries before resuming. Never infer a second order. | T01, T07 |
| Calendar · Calendar and Core scheduling | Assignee and interval | Keep Core conflicts and manual history. On return expose conflicts without moving confirmed appointments. | T08 |
| Warehouse · Warehouse or declared external authority | One owner per stock quantity and verified counts when local | Stop local movements. Keep deliveries. Recount affected stock keys on return, with no automatic backfill. | T02, T05 |
| Maintenance · service domain | Eligible asset, case and actual need | Stop new cases, imports and scheduled work. Complete active visits. Resume current periods only, with deduplication. | T03, T04 |
| Preliminary Accounting · finance or external authority | Declared source, eligible record and personal grant | Stop new finance operations. Preserve sales, links and grant history. Recheck grants on return. No retroactive debt. | T02, T06 |
| Logistics and Fleet · dispatch candidate | Multi-stop shipment, carrier or vehicle coordination | Resolve or hand off open trips first. Preserve individual deliveries and independent stock. Reconcile before restart. | T10 |
| Customer and Dealer Portal · external access candidate | Scoped external identity, recipient and document version | End external access. Preserve internal reports and receipts. Recheck recipients before restoring access. | T07, T09 |
| Messaging · Messaging | Authorized participant and current access | Suppress messaging routes, counts and pushes. Preserve handoff, approvals and read history. Recheck membership on return. | T07, T08 |
| Overview · permanent home | Signed-in user, current role and permitted sources | No off state in the target. Keep the shell and direct routes. Remove only inapplicable cards. | T08, T09 |
| Weekly Reports · weekly reporting | Period, responsible staff and scope | Resolve the open period before shutdown. Preserve archive and ownership. Do not generate missed obligations on return. | T09, T10 |
| Advanced Analytics and Reports · reporting | Authorized source, metric and period | Preserve source operations. Revalidate export scope and period on return. No retroactive performance penalty. | T09 |

**Dependent features.** Portfolio uses CRM and Sales. Samples use visits and
delivery. Routing uses Calendar. Warranty, checklists and service deadlines
belong to Maintenance. Lot and serial stock control belongs to Warehouse.
Collections belong to finance and shipments to Logistics. People and Calendar
contribute availability while Core checks occupancy. These do not each need
an operator toggle. Offline retry, integrations and decision support inherit
the owning operation's permissions and eligibility.

**Transition rule.** Preview affected work, preserved evidence and dependencies.
Reject a change with no safe completion path. Never cascade silently. Serialize
the operator change with the affected mutation under the owning contract and
record the audit atomically. Keep completion, correction and approval narrowly
scoped to existing work. Reversal is another versioned change. Preserve the
backed-up state during restore. Do not enable absent modules, replay a closed
period or assume a retained quantity is available. No routine change requires
SSH, environment edits, a service restart, a release or an R4 reseal.

## Five-step roadmap

[Program decision log](../backlog/2026-12-09-opnex-roadmap/README.md) ·
[ENG roadmap](../backlog/2026-12-01-flow-001a-eng-a/ENG-yol-haritasi-ve-karar-kaydi.md) ·
[ENG-B.1](../backlog/2026-12-01-flow-001a-eng-a/ENG-B.1-dongu-ve-karar.md)

| Step | Deliverable | Exit evidence |
|---|---|---|
| 1. Map ownership | Reconcile all 14 rows with current code and test references | Each row has an owner, minimum records, hard and optional dependencies, observed state, target, gaps and sources. Distinguish selectable areas from existing controls. |
| 2. Specify transitions | Document supported choices and safe changes per area | Cover admission, completion, retained reads, workers, reports, external ownership, restore and reopening. Resolve conflicts with #515–517 or name the decision needed. |
| 3. Check ENG eligibility | Compare the same sale across profiles | Identify effects created and suppressed per line, existing follow-up handling, retries, concurrency and role checks. |
| 4. Design installation profiles | Define F-13 onboarding and operator experience | Show impact preview, invalid choices and remedies, authorization, existing-installation migration, recovery and reversal. Measure second-installation effort separately from pricing. |
| 5. Verify combinations | Review the design, then test separately authorized slices | Record expected and observed outcomes, negative assertions, evidence, unresolved risks and owners for T01–T10. Separate design review from running software. |

Run steps 1–2 in parallel with current ENG. Settle these boundaries **before
coding Warehouse, Maintenance or Preliminary Accounting**. Do not reopen ENG
decisions or block independent fixes or UI work. Keep subsequent steps in order
for MOD-012. The steps describe work to do, not deployment authority.

### Related research priorities

This design precedes the following 15 research items. The order below is a
recommendation for first experiments, not a promised delivery schedule.
Portal and Logistics are the two standalone candidates **within this list**.
The other items comprise ten dependent features and three supporting capabilities.
These counts are independent of the 14 operating areas above.

1. **Validate existing work (1–3).** Trace one report total to its records,
   surface customers with no known next step, then resolve an uncertain visit
   submission after disconnect. Do not assume full offline writes are needed.
2. **Plan the field day (4–7).** Working hours and leave, sample feedback,
   delivery evidence, then route suggestions using verified service points.
3. **Extend service and stock (8–11).** Quality checks, warranty and service
   contracts, response deadlines and escalation, then sector-specific settings.
   Preserve units from the first movement. Generalize only repeated variation.
4. **Require evidence of additional value (12–15).** ERP exchange for repeated
   entry, Portal for recurring external access, Logistics for multi-job dispatch
   and AI only for measurable gain over simple rules. Rule-based ENG suggestions
   can proceed independently. Do not change assignments or dates without authority.

## Acceptance scenarios

**Planned, not run.** Use synthetic fixtures and test both expected effects
and the absence of unintended records, prompts and notifications.

| ID | Setup and action | Required result |
|---|---|---|
| T01 | Sales and delivery active. Warehouse, Maintenance and finance unused. Visit, approve, deliver 6 of 10 and follow up. | Keep actual delivery, one applicable follow-up and normal approval. No automatic new order for 4, extra form, service, stock, finance or performance penalty. |
| T02 | Stock and finance external. One account has two service points. Compare manual reference with connector outage. | No duplicate posting or balance. Invoice-address changes cannot move a confirmed visit. No automatic fallback to local ownership. |
| T03 | Sell a dental unit and gloves together with Maintenance enabled. | Only the qualifying line can suggest installation or service. Approval alone never decrements stock. |
| T04 | Record part use with Warehouse off. Disable Maintenance mid-visit. | Retain part evidence without posting. Permit required facts, revision and approval on that visit. Reject new cases and preventive jobs. No catch-up storm. |
| T05 | Disable at 100 units, change physical stock to 70, enable again. | Keep 100 historical until a fresh count. Reconcile minus 30 exactly once for that key. No unrelated vehicle is validated or interim delivery posted twice. |
| T06 | Disable finance, revoke access and reactivate. Try an old session. | Keep history without creating invoices, debts or reminders. Deny both read and write to the former grant holder. |
| T07 | Race shutdown against a stale form, direct request, worker, delayed response and retry. | Exactly one authorized commit before shutdown or a rejection with no effect. No stale message, new portal access, duplicate handoff or unauthorized replay. |
| T08 | Disable Calendar and Messaging during assigned work. Try to turn off Overview after transition. | Keep Overview available with no operator off action or accepted disable request. Reject conflicting assignments. Preserve work, handoff, approvals, PM/V3 evidence and required job notifications. No message pushes. Show conflicts on Calendar reopening without moving jobs. |
| T09 | Compare unused, unauthorized, unavailable and measured-zero sources. Check UI, counter and export. | Do not leak restricted records, count excluded work or replace unknown with zero. Preserve permitted historical reporting and internal receipts. |
| T10 | Attempt an invalid profile with open trips or an unresolved weekly period. Reverse a valid change and restore a backup. | Name the missing prerequisite. No silent enablement, stranded work or retrospective obligation. Preserve the applicable state, history and audit. |

## Agent instructions

1. Read [AGENTS.md](../../AGENTS.md), [DECISIONS.md](../../DECISIONS.md)
   (MOD-001–007, MOD-011, SCH-001 and MOD-012), [product scope](../../PRODUCT_REQUIREMENTS.md#configurability-boundary),
   the registry, current ENG plan and latest #515–517 heads. Compare the latest
   owner decision against current main and open PRs. Record the exact revision,
   source, effect and resolution of any discrepancy. Do not treat a planning
   record as proof that a capability shipped.
2. **First handoff:** enrich the 14-row matrix with file and test references
   per row, current behavior, data authority, enable conditions, optional and
   required dependencies, external source, stopped and preserved operations,
   open-work completion, reopening, T IDs and gaps against #515–517. Distinguish
   observations from accepted goals and unresolved technical choices. Start with
   [registry tests](../../server/tests/installation-module-registry-r0-postgres.test.ts),
   [operator tests](../../server/tests/operator-pilot-postgres.test.ts) and
   [Messaging tests](../../server/tests/messaging-runtime-module-postgres.test.ts).
3. Preserve existing operator controls, role separation, server checks,
   versioning, audit and idempotency. No PM/V3 switch, parallel flag system,
   generic workflow engine, integration bus, unsupported connector or R4
   activation tool. Do not move unrelated changes into ENG.
4. Only implement a separately authorized slice. Use isolated data and the
   verification rules in AGENTS.md. Never copy production customer records.
   Test stale UI, state changes, queued effects, retries, permission loss and
   restore. Mark skipped or blocked checks explicitly.
5. Close each step with date, reviewed SHA, PR, expected versus observed
   outcomes, commands and evidence, risks, decision owner and next step.
   Update the relevant repository plan and authorized MOD-012 Space handoff
   and affected area pages. Check authorization separately for code, merge,
   rollout and installation changes.

### Open technical decisions

Record supported external record types, first provider and direction, authority
to change business preferences, legacy product classification, exact completion
paths and storage design in steps 1–2. Do not guess defaults. A default-off
proposal for a fresh module is not permission to change an existing installation.
Tariff, seat limits, contracts and a launch date remain outside this record.
