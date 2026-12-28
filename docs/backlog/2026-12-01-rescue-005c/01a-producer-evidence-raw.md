# 01a — Producer evidence (raw)

> Provenance: read-only fleet scout run `20261201-145954-deepseek-wb-sg-d280` (DeepSeek v4.1 Flash, model verified) at `dab1ebe`. The lead re-checked PATCH (no receipt, `service.ts:3901`), JOB-012 `requestTime` before the lock (`service.ts:5835`), offboarding `opened_at = this.now()` without a monotonic guard (`offboarding.ts:785`, `:807`), the REOFFER request body (`ManagerRecoveryDrawer.tsx:1522`), `openAssignmentOffer` metadata (`service.ts:1416`) and the needs-action predicate (`repository.ts:5436`). Other rows are worker findings; treat them as evidence only after re-checking the cited line.

Read-only research. Repository checkout
branch at `origin/main` `dab1ebe` (Merge pull request #556 …). No file in the repository was created,
modified or deleted.

Scope: every code path in the server that OPENS, CLOSES or SUPERSEDES a `job_card_assignment_offers`
row, or RESOLVES a `job_card_change_requests` row, plus what each path persists that could link a
**source case** (closed/declined/released/expired offer, open change request) to the **result** of a
manager decision (new offer, reassignment, cancellation, linked job).

Verdict vocabulary used in column 9:
- `EXPLICIT` — one stored field/JSON object names both the source id and the result id.
- `TRANSACTION-STRUCTURAL` — provable only from same-transaction facts (identical `created_at` /
  `recorded_at`, identical `client_action_id`, canonical ordering, or a metadata object that names one
  side plus an unambiguous same-tx partner). The exact facts are stated per row.
- `NONE` — no persisted evidence.
- `N/A` — the path has no source case (it creates the first offer of a brand-new job).

Baseline facts used throughout:

- `job_card_activity_logs.created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
  (`server/src/db/migrations/002_delivery_tracer.sql:185`). PostgreSQL `NOW()` = **transaction start**,
  so every activity row written by one transaction carries the **identical** `created_at`.
- `job_card_assignment_offers.recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
  (`server/src/db/migrations/065_job_card_assignment_offers.sql:51`) — same property.
- `job_card_activity_logs.client_action_id VARCHAR(255)` nullable
  (`002_delivery_tracer.sql:184`).
- `job_card_assignment_history.activity_id UUID` FK → `job_card_activity_logs(id)`
  (`server/src/db/migrations/043_job_card_schedule_and_assignment_history.sql:58-60`).
- `job_card_assignment_offers.assignment_history_id UUID` — "Deliberately not a FK"
  (`065_job_card_assignment_offers.sql:35-38`).
- `processed_actions.response_body JSONB` (`002_delivery_tracer.sql:205`); written by
  `server/src/db/critical-action.ts:193-199` (`status='completed', status_code=200, response_body=$2`).

---

## 1. Evidence table

| # | Path id + name | HTTP route / handler / service fn (file:line) | Idempotency + source identity in body | Locks / transaction | Offer effects (order) | Change-request effects | Activity rows in the same tx (event_type + metadata + client_action_id) | Other persisted link | Causal verdict from persisted data |
|---|---|---|---|---|---|---|---|---|---|
| P01 | Routine create | `POST /api/job-cards` → `handlers.create` (`handlers.ts:221`) → `service.create` (`service.ts:1930`), offer at `service.ts:2073` | `executeCriticalAction` `operationKey='JOB_CREATE'` (`service.ts:1968`), `requestHash=jobCardCreateRequestHash(input)` (`:1971`, `critical-action-request-hash.ts:370-387`). No source identity in body. | `lockUsersInOrder([assignedTo])` `:1974` → `createJobCard` `:2006` (new row) → `openAssignmentOffer` `:2073`. `expectedVersion` n/a. | Opens 1 offer `opened_reason='CREATE'` (`:2076`), or inserts already-`WITHDRAWN`/`PLANNED_WINDOW_PASSED` (`service.ts:1406-1413`). Closes nothing. | none | `JOB_CREATED` `:2052-2059` metadata `{customerFrequencyAdvisory}` or absent, `client_action_id` **set**. `JOB_ASSIGNMENT_OFFER_OPENED` `:1416-1427` metadata `{"offerId":"<uuid>","openedReason":"CREATE","acceptanceDueAt":"<iso>","urgentReason":null}` — **no** `client_action_id`. Optional `JOB_ASSIGNMENT_OFFER_WITHDRAWN` `:1440-1446` metadata `{"offerId":"<uuid>","closeReason":"PLANNED_WINDOW_PASSED"}` — no `client_action_id`. | `processed_actions.response_body = {"jobCardId":"<uuid>"}` (`service.ts:2083`) — **no offerId**. `job_card_assignment_history` row via `appendCreationHistory` with `activity_id = NULL`, `source='CREATE'` (`repository.ts:4081-4087`). | N/A (no source case) |
| P02 | Product-delivery create | `POST /api/job-cards/product-deliveries` → `handlers.createProductDelivery` (`handlers.ts:223`) → `service.createProductDelivery` (`service.ts:3018`), offer at `:3130` | `executeCriticalAction` `operationKey='PRODUCT_DELIVERY_CREATE'` (`:3038`), hash `productDeliveryCreateRequestHash` (`:3039`, `critical-action-request-hash.ts:389-408`). No source identity. | `lockUsersInOrder` `:3042` → `createJobCard` `:3078` → `openAssignmentOffer` `:3130`. | Opens `opened_reason='CREATE'` (`:3133`); may insert already-closed `PLANNED_WINDOW_PASSED`. | none | `JOB_CREATED` `:3107-3111` `client_action_id` set, no metadata. `JOB_ASSIGNMENT_OFFER_OPENED` `:1416-1427` — no `client_action_id`. | `response_body = {"jobCardId","version"}` (`:3139`) — no offerId. Assignment-history row `activity_id=NULL`, `source='CREATE'`. | N/A |
| P03 | Sale approval delivery (single-card APPROVE) | `POST /api/job-cards/:id/approve` → `handlers.approve` (`handlers.ts:410`) → `service.approve` (`service.ts:6492`) → `runLifecycle` → `createSaleApprovalDelivery` (`service.ts:2893`), offer at `:2992` | 049 lifecycle intent + `processed_actions`: `operationKey='JOB_APPROVE:<jobCardId>'` (`service.ts:8803`, def at `:6495`), `requestHash=lifecycleRequestHash({command,expectedVersion,note,approveFollowUp,delivery,...})` (`:8809-8827`; `critical-action-request-hash.ts:200-248`). Body carries **no** offer/job source id; `delivery.assignedTo`/`scheduledAt` are new facts. | `reserveLifecycleIntent` (short tx, sorted JobCard locks `repository.ts:5617-5637`) → `finalizeLifecycleIntent`: `lockUsers` (`service.ts:8105-8154`) → `lockReferences` (`:8161`) → `getJobForUpdate` (`:7542`) → `transitionWithVersion` (`:7718`) → delivery create. `expectedVersion` checked `:7544`. | Opens `opened_reason='SALE_APPROVAL'` (`:2995`) on the **new delivery card**; may be inserted already-`WITHDRAWN`/`PLANNED_WINDOW_PASSED`. Closes nothing on the sale. | none | On the delivery card: `JOB_CREATED` `:2969-2972` (`client_action_id` set). `JOB_ASSIGNMENT_OFFER_OPENED` `:1416-1427` (no `client_action_id`). On the sale: `SALE_DELIVERY_CREATED` `:3002-3014` metadata `{"deliveryJobCardId":"<uuid>","assignedTo":"<uuid>","scheduledAt":"<iso>","itemCount":n,"items":[{"productId","quantity"}]}`, `client_action_id` set. `JOB_APPROVED` on the sale `:7894-7903` with `client_action_id` set. | `job_cards.delivery_source_sale_id = sale.id` (`service.ts:2950`; column `071_sale_standalone_and_delivery_link.sql:27`). Receipt `response_body.deliveryJobCardId` (`service.ts:8095`). | TRANSACTION-STRUCTURAL — 2-hop explicit chain, no single field names sale **and** offer: `sale → delivery` is EXPLICIT (`delivery_source_sale_id`, `SALE_DELIVERY_CREATED.metadata.deliveryJobCardId`); `delivery → offer` is EXPLICIT (`JOB_ASSIGNMENT_OFFER_OPENED.metadata.offerId`); both hops share one `created_at` and one `client_action_id`. |
| P04 | Pair approve delivery (SALE-002 pair) | `POST /api/job-cards/:id/approve` with `expectedSaleVersion` → `runPairLifecycle` → `applyPairApprove` (`service.ts:7361`) → `createSaleApprovalDelivery` at `:7414` | `operationKey=<PAIR_OPERATION>:<visitId>` (`service.ts:6835`), hash `salePairLifecycleRequestHash` (`critical-action-request-hash.ts:286-308`) which includes **both** `visitId` and `saleId` and both expected versions. | Sorted pair JobCard locks in `reserveLifecycleIntent` (`repository.ts:5617-5637`), then `applyPairApprove` → `createSaleApprovalDelivery`. | Same as P03 (`opened_reason='SALE_APPROVAL'` at `:2995`) on the new delivery card. | `APPROVE` closes an OPEN request as `SUPERSEDED` via `applyPairCardTransition` (`service.ts:7180-7199`). | Same as P03 on the delivery card; `SALE_DELIVERY_CREATED` on the sale; `JOB_APPROVED` on both cards. | `delivery_source_sale_id`; receipt `linkedSaleJobCardId` + `deliveryJobCardId` (`:7428-7429`). | TRANSACTION-STRUCTURAL — same as P03. |
| P05 | Follow-up create | `POST /api/job-cards/:id/follow-ups` → `handlers.createFollowUp` (`handlers.ts:271`) → `service.createFollowUp` (`service.ts:3153`) → `createFollowUpChild` (`:3273`) → `openAssignmentOffer` `:3540` | `executeCriticalAction` `operationKey='JOB_FOLLOW_UP_CREATE:<sourceJobCardId>'` (`:3177`), hash `followUpCreateRequestHash(sourceJobCardId, input)` (`:3178`). Body names the **source job** in the path, not an offer/CR id. | `getFollowUpSource` unlocked `:3182` → `lockUsersInOrder([sourceAssignee, assignee])` `:3193` → `getFollowUpSource(forUpdate)` `:3198` → `createJobCard` `:3462` → offer `:3540`. | Opens `opened_reason='FOLLOW_UP_CREATE'` (`:3294`) on the child; may be already-`PLANNED_WINDOW_PASSED`. | none | Child `JOB_CREATED` `:3515-3526` metadata `{"sourceJobCardId":"<uuid>"}`, `client_action_id` set. `JOB_ASSIGNMENT_OFFER_OPENED` `:1416-1427` — no `client_action_id`. | `job_cards.source_job_card_id` (`:3479`); `job_card_assignment_history` `source='FOLLOW_UP_CREATE'`, `activity_id=NULL` (`repository.ts:4081-4087`). Receipt `response_body={"jobCardId"}` (`:3309`). | TRANSACTION-STRUCTURAL — `child.source_job_card_id` is EXPLICIT for source→child; child→offer only via `JOB_ASSIGNMENT_OFFER_OPENED.metadata.offerId` in the same tx (identical `created_at`). No field names source job **and** offer. |
| P06 | Approve follow-up child (single-card APPROVE) | `service.approve` → `runLifecycle` → `createApprovalFollowUpChild` (`service.ts:3326`) → `createFollowUpChild` → offer `:3540` | Same intent as P03 (`JOB_APPROVE:<jobCardId>`, `service.ts:8803`). | Same as P03; child created after `transitionWithVersion`. | Opens `opened_reason='APPROVE_FOLLOW_UP'`, `direct=false` (`:3372`). May be already-`PLANNED_WINDOW_PASSED`. | `APPROVE` closes an OPEN request `SUPERSEDED` (`:7800-7819`). | Child `JOB_CREATED` metadata `{"sourceJobCardId":"<uuid>"}`, `client_action_id` set. `JOB_ASSIGNMENT_OFFER_OPENED` — no `client_action_id`. On the parent: `JOB_APPROVED` metadata `{followUpProposal:{...}}` (`:7858-7868`), `client_action_id` set. | `source_job_card_id`; receipt `followUpJobCardId` (`:8094`). | TRANSACTION-STRUCTURAL — same shape as P05. |
| P07 | Pair approve follow-up child | `applyPairApprove` → `createApprovalFollowUpChild` at `service.ts:7390` | Pair intent (`service.ts:6835`). | Pair locks. | `opened_reason='APPROVE_FOLLOW_UP'` (`:3372`). | `APPROVE` → `SUPERSEDED` (`:7180-7199`). | As P06. | `source_job_card_id`; receipt `followUpJobCardId` (`:7427`). | TRANSACTION-STRUCTURAL |
| P08 | Cancel with replacement (JOB-009) | `POST /api/job-cards/:id/cancel` with `followUpContinuity.decision='RESCHEDULE'` → `service.cancel` (`:6579`) → `runLifecycle` → `createFollowUpChild` at `:8046` | 049 intent `operationKey='JOB_CANCEL:<jobCardId>'` (`:6581`), hash includes `cancelReason` and `cancelContinuity{scheduledAt}` (`critical-action-request-hash.ts:212-218`). No source offer/CR id in body. | `getJobForUpdate` `:7542` → `transitionWithVersion` `:7718` (CANCELLED) → `withdrawOpenAssignmentOffer` `:7788` → `createFollowUpChild` `:8046`. | On the **cancelled** job: latest OPEN → `WITHDRAWN`/`CANCELLED` (`:7788-7793`). On the **replacement** job: opens `opened_reason='CANCEL_REPLACEMENT'`, `direct=false` (`:8071-8074`). | `CANCEL` closes an OPEN request as `CANCELLED` (`:7800-7819`). | `JOB_CANCELLED` on the cancelled job `:7894-7903` metadata `{followUpContinuity:{decision:'RESCHEDULE',scheduledAt}}`, `client_action_id` set. `JOB_ASSIGNMENT_OFFER_WITHDRAWN` `:1494-1500` metadata `{"offerId":"<uuid>","closeReason":"CANCELLED"}` — **no** `client_action_id`. `JOB_CHANGE_REQUEST_RESOLVED` `:7812-7818` metadata `{"requestId":"<uuid>","resolution":"CANCELLED","linkedJobCardId":null}` — **no** `client_action_id`. Replacement `JOB_CREATED` `:3515-3526` metadata `{"sourceJobCardId":<parent's source>,"replacesJobCardId":"<cancelled uuid>"}` (`:8066-8068`), `client_action_id` set. | Receipt `response_body.followUpJobCardId` (`:8094`). `source_job_card_id` on the replacement. | TRANSACTION-STRUCTURAL — the cancelled→replacement link is EXPLICIT (`JOB_CREATED.metadata.replacesJobCardId` + receipt), but no stored field names the withdrawn offer **and** the replacement offer. Same-tx: identical `created_at`, identical `client_action_id` on both `JOB_CANCELLED` and the replacement `JOB_CREATED`. |
| P09 | PATCH reassign | `PATCH /api/job-cards/:id` → `handlers.patch` (`handlers.ts:345`) → `service.patch` (`service.ts:3852`), offer block `:4585-4601` | **NONE.** `repository.executeTransaction` (`repository.ts:6538-6556`) — no `processed_actions` claim, no request hash, no `client_action_id` in `PATCH_FIELDS` (`handlers.ts:178-187`) or `JOB_CARD_PATCH_FIELDS` (`service.ts:467-473`). Body carries `expectedVersion` + fields; **no** `offerId`, **no** `changeRequestId` unless `changeRequestResolution` is sent. | `getJob` snapshot `:3902` → `lockUsersInOrder([assignedTo, newAssignee])` `:3945-3951` → `getJobForUpdate` `:3952` → `requestTime=this.now()` `:3963` (post-lock) → `updateFieldsWithVersion` `:4340` → `withdrawOpenAssignmentOffer` `:4586` → `openAssignmentOffer` `:4592`. Version checked twice (`:3904`, `:3954`). | 1) Latest OPEN → `WITHDRAWN`, `close_reason='REASSIGNED'` (`:4590`). 2) Opens `opened_reason='REASSIGN'` (`:4595`). Order fixed: withdraw then open. | none (unless `changeRequestResolution` sent — see P22) | `JOB_ASSIGNED` `:4404-4408` `oldValue{assignedTo}`/`newValue{assignedTo}` — **no** `client_action_id`, no metadata. `JOB_FIELDS_UPDATED` `:4426-4434` — no `client_action_id`. `JOB_ASSIGNMENT_OFFER_WITHDRAWN` `:1494-1500` metadata `{"offerId":"<uuid>","closeReason":"REASSIGNED"}` — no `client_action_id`. `JOB_ASSIGNMENT_OFFER_OPENED` `:1416-1427` metadata `{"offerId":"<uuid>","openedReason":"REASSIGN","acceptanceDueAt":"<iso>","urgentReason":…}` — no `client_action_id`. | `job_card_assignment_history` row: `source='PATCH_REASSIGN'`, `activity_id = JOB_ASSIGNED activity id` (`:4563-4569`), `changed_at=requestTime`. Response `assignmentTransitionId` = that activity id (`:4607`). **No** `processed_actions` row at all. | TRANSACTION-STRUCTURAL — source offer id and result offer id are **never** in one field. Provable only because both offers and both `JOB_ASSIGNMENT_OFFER_*` activities share one `created_at`, one `recorded_at` and one `assignment_history.activity_id`/`assignmentTransitionId`, with canonical order `withdrawn.offer.closed_at <= opened.offer.opened_at`. |
| P10 | PATCH reschedule | same route, `scheduleChanged` branch, offer block `:4585-4601` | Same as P09 (no idempotency, no source id). | Same as P09. `appendScheduleRevision` `:4453-4460` (`source='RESCHEDULE'`). | 1) Latest OPEN → `WITHDRAWN`/`'RESCHEDULED'`. 2) Opens `opened_reason='RESCHEDULE'` (`:4595`). | none (unless P22) | `JOB_FIELDS_UPDATED` — no `client_action_id`. `JOB_ASSIGNMENT_OFFER_WITHDRAWN` metadata `{"offerId":"<uuid>","closeReason":"RESCHEDULED"}`. `JOB_ASSIGNMENT_OFFER_OPENED` metadata `{"offerId":"<uuid>","openedReason":"RESCHEDULE",…}`. All no `client_action_id`. | `job_card_schedule_revisions` row (`source='RESCHEDULE'`, `created_at=requestTime`). No `processed_actions` row. | TRANSACTION-STRUCTURAL — same as P09. |
| P11 | Reoffer | `POST /api/job-cards/:id/assignment-offers/reoffer` → `handlers.reofferAssignment` (`handlers.ts:369`) → `service.reofferAssignment` (`service.ts:5636`) | `executeCriticalAction` `operationKey='JOB_ASSIGNMENT_REOFFER:<jobCardId>'` (`:5655`), hash `reofferAssignmentRequestHash(jobCardId, expectedVersion, pastStartAcknowledgement)` (`:5662-5664`; `critical-action-request-hash.ts:519-530`). Body has **no** `offerId` and **no** `changeRequestId` (`handlers.ts:198-200`). | `getJob` `:5667` → `lockUsersInOrder([assignedTo])` `:5670` → `getJobForUpdate` `:5671` → version+assignee fence `:5680` → `getLatestAssignmentOffer` `:5693` → `assertCalendarAvailability` `:5715` → close `:5725` → open `:5769` → `bumpVersion` `:5784`. | 1) If latest is OPEN **and overdue**: `EXPIRED`, `closed_by=NULL`, `close_reason=NULL` (`:5725-5735`). 2) Opens `opened_reason='REOFFER'` (`:5772`). | none — reoffer never touches `job_card_change_requests` (no such code in `:5636-5807`). | `JOB_ASSIGNMENT_OFFER_EXPIRED` `:5743-5753` metadata `{"offerId":"<uuid>","acceptanceDueAt":"<iso>","supersededByReoffer":true}` — **no** `client_action_id`. `JOB_ASSIGNMENT_OFFER_OPENED` `:1416-1427` metadata `{"offerId":"<uuid>","openedReason":"REOFFER",…}` — no `client_action_id`. | `processed_actions.response_body = {"jobCardId","offerId":"<new offer>","acceptanceDueAt","urgentReason"}` (`:5792-5797`) — **the new offerId is persisted**. The superseded (expired) offer id is **not** in the receipt. | TRANSACTION-STRUCTURAL — the expired offer id exists only in `JOB_ASSIGNMENT_OFFER_EXPIRED.metadata.offerId`; the new offer id in `JOB_ASSIGNMENT_OFFER_OPENED.metadata.offerId` and in the receipt. Both activities share one `created_at`; both offers share one `recorded_at`. No single field names both. |
| P12 | Accept proposal (JOB-012) | `POST /api/job-cards/:id/assignment-offers/accept-proposal` → `handlers.acceptAssignmentProposal` (`handlers.ts:378`) → `service.acceptAssignmentProposal` (`service.ts:5817`) | `executeCriticalAction` `operationKey='JOB_ASSIGNMENT_ACCEPT_PROPOSAL:<jobCardId>'` (`:5836`), hash `acceptAssignmentProposalRequestHash(jobCardId, expectedVersion, offerId)` (`:5848-5850`; `critical-action-request-hash.ts:537-547`). **Body carries `offerId`** (`handlers.ts:202-204`) and it **is** validated against the DB under the JobCard lock: `latest.id !== offerId → 409` (`service.ts:5873-5881`). | `getJob` `:5853` → `lockUsersInOrder([assignedTo])` `:5856` → `getJobForUpdate` `:5859` → version check `:5861` → `getLatestAssignmentOffer` `:5873` → `assertCalendarAvailability` `:5898` → `transitionWithVersion` `:5909` → `markAssignmentOfferProposalAccepted` `:5972` → `insertAssignmentOffer` `:5983`. | Closes **nothing**. Marks the source offer: `proposal_accepted_at`, `proposal_accepted_by` (`repository.ts:4433-4442`, one-way, `state IN ('DECLINED','RELEASED') AND proposal_accepted_at IS NULL`). Then inserts a **new offer already `ACCEPTED`**: `opened_reason='PROPOSAL_ACCEPTED'`, `opened_at=requestTime`, `closed_at=requestTime`, `closed_by=job.assignedTo` (`service.ts:5983-6001`). | none | `JOB_FIELDS_UPDATED` `:5946-5958` metadata `{"via":"TIME_PROPOSAL","proposalOfferId":"<source offer>"}` — **no** `client_action_id`. `JOB_ACCEPTED` `:6003-6017` metadata `{"via":"TIME_PROPOSAL","offerId":"<new offer>","proposalOfferId":"<source offer>","proposerId":"<assignee>"}`, `client_action_id` **set**. | `processed_actions.response_body = {"jobCardId","offerId":"<new offer>","scheduledAt","scheduledEndsAt"}` (`:6028-6034`). `job_card_schedule_revisions` row. | **EXPLICIT** — the single `JOB_ACCEPTED.metadata` object names **both** the source offer (`proposalOfferId`) and the result offer (`offerId`). Corroborated by `RESCUE-005/C1` which joins exactly on `proposalOfferId`/`offerId` (`intervention-history-repository.ts:264-282`). |
| P13 | Offboarding transfer | `POST` people offboarding → `offboarding.ts` `appendJobAssignmentEffect` (`:708`) + `appendAssignmentOfferEffect` (`:773`) | **No `processed_actions` / intent.** Activity ids are derived: `client_action_id = "<clientActionId>:job:<jobCardId>"` (`:725`) and `"<clientActionId>:<resourceKeySuffix>"` (`:883`). No offer id in the request. | Raw SQL, no `getLatestAssignmentOffer` read at all. Order: `JOB_ASSIGNED` insert `:717-726` → `job_card_assignment_history` `:729-735` → `UPDATE job_card_assignment_offers … WHERE state='OPEN'` `:803-810` → `INSERT job_card_assignment_offers` `:822-836`. | 1) **Every** OPEN offer on the job → `WITHDRAWN`, `close_reason='OFFBOARDING_TRANSFER'`, `closed_by=actor` (`:804-809`) — note the predicate is `state='OPEN'` only, **not** scoped to the offboarded assignee. 2) Inserts `opened_reason='OFFBOARDING_TRANSFER'`, `assignment_history_id` literal `NULL`, `opened_at = this.now()` (`:827`, `:785`); may be inserted already-`WITHDRAWN`/`PLANNED_WINDOW_PASSED` (`:832-835`). | none | `JOB_ASSIGNED` `:718-725` metadata `{"reason":"STAFF_OFFBOARDED"}`, `client_action_id = "<id>:job:<jobCardId>"`. `JOB_ASSIGNMENT_OFFER_WITHDRAWN` `:812-819` metadata `{"offerId":"<uuid>","closeReason":"OFFBOARDING_TRANSFER"}`. `JOB_ASSIGNMENT_OFFER_OPENED` `:838-850` metadata `{"offerId":"<uuid>","openedReason":"OFFBOARDING_TRANSFER","acceptanceDueAt":"<iso>","urgentReason":…}`. Derived `client_action_id` on each (`:883`). | `job_card_assignment_history` `source='OFFBOARDING'`, `activity_id = JOB_ASSIGNED activity id`, `changed_at = activity.created_at` (`:729-735`). No receipt. | TRANSACTION-STRUCTURAL — the withdrawn and opened offer ids never co-occur; both appear only in separate activity `metadata.offerId` fields written by one transaction (same `created_at`, common `client_action_id` prefix). |
| P14 | Expiry worker | cron `assignment-offer-expiry-worker.ts` `runOnce` → `expire` (`:165`) | **NONE.** No `client_action_id`, no receipt. Uniqueness comes from `job_card_assignment_offer_notifications UNIQUE (offer_id, kind)` (`065…:184-185`) and the offer state predicate. | `getJob`+`getLatestAssignmentOffer` snapshot `:111-112` → `lockAssigneesInOrder` `:117` → `getJobForUpdate` `:121` → re-read offer `:128` → in-flight intent check `:183-189` → `insertAssignmentOfferNotification` `:192` → `closeAssignmentOffer` `:201-211`. | Latest OPEN → `EXPIRED`, `closed_by=NULL`, `close_reason=NULL`, `closed_at=scanTime` (`:201-211`). Opens nothing. | none | `JOB_ASSIGNMENT_OFFER_EXPIRED` `:217-231` metadata `{"offerId":"<uuid>","openedReason":"<reason>","acceptanceDueAt":"<iso>","urgentReason":…,"closedAt":"<iso>"}`, `actor_id = NULL` (`:307-313`), **no** `client_action_id`. Also `JOB_ASSIGNMENT_REMINDER_SENT` `:269-282` metadata `{"offerId","acceptanceDueAt","urgentReason","sentAt"}`. | `job_card_assignment_offer_notifications` row `(offer_id, 'ACCEPTANCE_EXPIRED', sent_at=scanTime)` (`:192-197`). No receipt. | N/A for a "manager decision" — this is a clock close, not a decision. The offer→its own close is EXPLICIT (`metadata.offerId` + the row itself). |
| P15 | Decline | `POST /api/job-cards/:id/decline` → `handlers.decline` (`handlers.ts:357`) → `service.declineAssignment` (`service.ts:6206`) → `runLifecycle` | 049 intent `operationKey='JOB_DECLINE_ASSIGNMENT:<jobCardId>'` (`:6213`), `requestHash=lifecycleRequestHash` incl. `assignmentReason{code,text,suggestedSolution?,proposedScheduledAt?}` (`critical-action-request-hash.ts:219-240`). Body has **no** `offerId` (`handlers.ts:191-197`). Offer is resolved implicitly as "the job's latest offer" under lock. | `reserveLifecycleIntent` (sorted JobCard locks, `repository.ts:5617-5637`) → `finalizeLifecycleIntent`: `lockUsers` `:8105` → `getJobForUpdate` `:7542` → `assertAssignmentOfferCommand` `:7559` → `transitionWithVersion` `:7718` → `closeAssignmentOffer` `:7747`. | Latest OPEN → `DECLINED`, `closed_by=actor`, `close_reason=<reasonCode>`, `close_text=<reasonText>`, `suggested_solution`, `proposed_scheduled_at` (`:7747-7764`). Opens nothing. | none | `JOB_ASSIGNMENT_DECLINED` `:7894-7903` metadata `{"offerId":"<uuid>","reasonCode":"<code>","reasonText":"<text>",("suggestedSolution":"…"),("proposedScheduledAt":"<iso>")}` (`:7772-7784`), `client_action_id` **set** (`:7899`). | `processed_actions.response_body` = `JobCardMutationReceipt {jobCardId, evaluatedAt}` (`:8090-8097`) — **no offerId**. `job_card_lifecycle_intents` PENDING/COMPLETED row. | The offer→close is EXPLICIT (`metadata.offerId`); there is **no result** to link (decline is the source case). |
| P16 | Release | `POST /api/job-cards/:id/release` → `handlers.release` (`handlers.ts:363`) → `service.releaseAssignment` (`:6233`) | `operationKey='JOB_RELEASE_ASSIGNMENT:<jobCardId>'` (`:6240`); hash as P15. No `offerId` in body. | As P15; `materializeLateStartIfBreached` first (`:7618-7628`). | Latest offer `ACCEPTED` → `RELEASED`, same reason/suggestion/proposal fields (`:7747-7764`, `expectedState='ACCEPTED'` at `:7751`). | none | `JOB_ASSIGNMENT_RELEASED` metadata `{"offerId":"<uuid>","reasonCode":…,"reasonText":…,…}`, `client_action_id` set. | Receipt `{jobCardId, evaluatedAt}` — no offerId. | Offer→close EXPLICIT; no result. |
| P17 | Accept assignment | `POST /api/job-cards/:id/accept` → `handlers.accept` (`handlers.ts:355`) → `service.acceptAssignment` (`:6188`) | `operationKey='JOB_ACCEPT_ASSIGNMENT:<jobCardId>'` (`:6190`); hash with no `assignmentReason`. No `offerId` in body. | As P15. | Latest OPEN → `ACCEPTED`, `closed_by=actor`, `close_reason=NULL` (`:7747-7764`). | none | `JOB_ACCEPTED` `:7894-7903` metadata `{"offerId":"<uuid>"}` (`:7772-7773`), `client_action_id` set. | Receipt `{jobCardId, evaluatedAt}` — no offerId. | Offer→close EXPLICIT; no result. |
| P18 | Cancel (withdraw live OPEN offer) | `POST /api/job-cards/:id/cancel` → `handlers.cancel` (`handlers.ts:431`) → `service.cancel` (`:6579`) → `runLifecycle` `:7786-7794` | `operationKey='JOB_CANCEL:<jobCardId>'` (`:6581`); hash includes `cancelReason` + `cancelContinuity` (`critical-action-request-hash.ts:212-218`). No source id in body. | As P15. | Latest OPEN → `WITHDRAWN`, `close_reason='CANCELLED'` (`:7788-7793`). | OPEN request → `CANCELLED` (`closeOpenChangeRequest`, `:7802-7808`) + `JOB_CHANGE_REQUEST_RESOLVED`. | `JOB_CANCELLED` (metadata `{followUpContinuity}`, `client_action_id` set). `JOB_ASSIGNMENT_OFFER_WITHDRAWN` `:1494-1500` metadata `{"offerId":"<uuid>","closeReason":"CANCELLED"}` — **no** `client_action_id`. `JOB_CHANGE_REQUEST_RESOLVED` `:7812-7818` metadata `{"requestId":"<uuid>","resolution":"CANCELLED","linkedJobCardId":null}` — **no** `client_action_id`. | Receipt `{jobCardId, evaluatedAt, followUpJobCardId?}` — no offerId, no changeRequestId. | TRANSACTION-STRUCTURAL — the withdrawn offer, the closed request and `JOB_CANCELLED` share one `created_at` and the `JOB_CANCELLED.client_action_id`; no field names offer **and** request. |
| P19 | Invalidate | `POST /api/job-cards/:id/invalidate` → `handlers.invalidate` (`handlers.ts:433`) → `service.invalidate` (`service.ts:1702`) | `executeCriticalAction` `operationKey='JOB_INVALIDATE:<jobCardId>'` (`:1730`), hash `jobCardInvalidationRequestHash(jobCardId, normalizedInput)` (`:1737`). No source id in body. | `lockUsersInOrder([actor])` if a note `:1743-1745` → `getJobForUpdate` `:1746` → `invalidateWithVersion` `:1765` → `closeOpenChangeRequest` `:1792` → `withdrawOpenAssignmentOffer` `:1883`. | Latest OPEN → `WITHDRAWN`, `close_reason='INVALIDATED'` (`:1883-1888`). | OPEN request → `SUPERSEDED` (`:1792-1798`) + `JOB_CHANGE_REQUEST_RESOLVED` `:1800-1808`. | `JOB_INVALIDATED` `:1818-1831` metadata `{"reasonCode":…,"closedOverdueIncidents":n,("noteId")}`, `client_action_id` **set**. `JOB_CHANGE_REQUEST_RESOLVED` `:1800-1808` metadata `{"requestId":"<uuid>","resolution":"SUPERSEDED","linkedJobCardId":null}` — **no** `client_action_id`. `JOB_ASSIGNMENT_OFFER_WITHDRAWN` metadata `{"offerId":"<uuid>","closeReason":"INVALIDATED"}` — no `client_action_id`. | `audit_events` row with `metadata {reasonCode, clientActionId, operationKey}` (`:1832-1843`). Receipt `{jobCardId, evaluatedAt}`. | TRANSACTION-STRUCTURAL — same as P18. |
| P20 | Change request create | `POST /api/job-cards/:id/change-requests` → `handlers.createChangeRequest` (`handlers.ts:486`) → `service.createChangeRequest` (`service.ts:5400`) | `executeCriticalAction` `operationKey='JOB_CHANGE_REQUEST_CREATE:<jobCardId>'` (`:5413`), hash `changeRequestCreateRequestHash(jobCardId,{reasonCode,reasonText})` (`:5420`). No source id. | `getJob` `:5423` → `lockUsersInOrder([assignedTo])` `:5429` → `getJobForUpdate` `:5430` → `getOpenChangeRequest` `:5441` → `insertChangeRequest` `:5449`. Partial unique index on OPEN rows is the second guard (`064…:110-112`). | none | Inserts OPEN row: `state='OPEN'`, `requested_at=requestTime`, `job_status_at_request`, `client_action_id` persisted (`repository.ts:4287-4297`; column `064…:32`). | `JOB_CHANGE_REQUESTED` `:5459-5470` metadata `{"requestId":"<uuid>","reasonCode":"<code>","jobStatusAtRequest":"<status>"}`, `client_action_id` set. | `processed_actions.response_body = {"jobCardId","changeRequestId","requestedAt"}` (`:5483-5487`) — **the request id is persisted**. | N/A (source-case creation). The request→its own create is EXPLICIT in the receipt. |
| P21 | Change request resolve (standalone) | `POST /api/job-cards/:id/change-requests/:requestId/resolve` → `handlers.resolveChangeRequest` (`handlers.ts:492`) → `service.resolveChangeRequest` (`service.ts:5510`) → `resolveChangeRequestInTransaction` (`:1255`) | `executeCriticalAction` `operationKey='JOB_CHANGE_REQUEST_RESOLVE:<changeRequestId>'` (`:5539`), hash `changeRequestResolveRequestHash(jobCardId, changeRequestId, {resolution,note,linkedJobCardId})` (`:5546-5550`). **Body carries the source id in the path**; validated `FOR UPDATE` (`:1268-1273`) and state-checked `:1274-1280`. | `getJob` `:5553` → `lockUsersInOrder([assignedTo])` `:5555` → `getJobForUpdate` `:5556` → `getChangeRequestForUpdate` `:1268` → `resolveOpenChangeRequest` `:1285`. Order: users → job → request. | none | `state='CLOSED'`, `resolution`, `resolved_by`, `resolved_at=requestTime`, `resolution_note`, `linked_job_card_id` (`repository.ts:4330-4337`; `linkedJobCardId` validated to be a different same-org job at `service.ts:1281-1284`). | `JOB_CHANGE_REQUEST_RESOLVED` `:1302-1313` metadata `{"requestId":"<uuid>","resolution":"<R>","linkedJobCardId":"<uuid>\|null"}`, `client_action_id` **set** (`:1307`). | `processed_actions.response_body = {"jobCardId","changeRequestId","resolution","resolvedAt"}` (`:5567-5572`). `job_card_change_requests.linked_job_card_id` is the only durable request→job link. | **EXPLICIT** for request→resolution (`metadata.requestId` + `resolution` + `linkedJobCardId`; receipt too). For `LINKED_JOB_CREATED`, request→linked job is EXPLICIT via `linked_job_card_id`. Request→**offer** is **NONE** (this command never opens an offer). |
| P22 | Change request resolve inside PATCH | `PATCH /api/job-cards/:id` with `changeRequestResolution` → `service.patch` `:4183-4218` (guards) and `:4510-4519` (write) | **NONE** (no `processed_actions`, no `client_action_id`; see P09). Body carries `changeRequestResolution.changeRequestId` and is validated `FOR UPDATE` for `CORRECTED` at `:4195-4207`; `RESCHEDULED` requires `scheduleRevisionChanged` `:4189-4193`. | users `:3945` → job `:3952` → (CORRECTED pre-check) request `:4195` → resolve at `:4511` (which re-locks the request `:1268`). | If the patch also changes assignee/schedule, the P09/P10 offer pair runs at `:4585-4601` **after** the resolve. | `state='CLOSED'`, `resolution`, `resolved_by=actor`, `resolved_at=requestTime`, `resolution_note`, `linked_job_card_id=NULL` (`:4511-4517`). | `JOB_CHANGE_REQUEST_RESOLVED` `:1302-1313` metadata `{"requestId":"<uuid>","resolution":"<R>","linkedJobCardId":null}` — `client_action_id` **NULL** (`input.clientActionId` undefined for PATCH). Plus `JOB_ASSIGNMENT_OFFER_*` rows as P09/P10. | none — no receipt. | TRANSACTION-STRUCTURAL — the closed request and the new offer are linked only by one transaction (identical `created_at` / `recorded_at`) and by `JOB_CHANGE_REQUEST_RESOLVED.metadata.requestId` sitting beside `JOB_ASSIGNMENT_OFFER_OPENED.metadata.offerId`. No field names both. |
| P23 | Approve (SUPERSEDED close, single card) | `POST /api/job-cards/:id/approve` → `runLifecycle` `:7800-7819` | `operationKey='JOB_APPROVE:<jobCardId>'`. | As P03. | none on the parent (offer closes only via ACCEPT/DECLINE/RELEASE). Child offers per P06. | OPEN request → `SUPERSEDED` (`:7800-7819`). | `JOB_APPROVED` (`client_action_id` set) + `JOB_CHANGE_REQUEST_RESOLVED` `:7812-7818` metadata `{"requestId":"<uuid>","resolution":"SUPERSEDED","linkedJobCardId":null}` — **no** `client_action_id`. | Receipt `{jobCardId, evaluatedAt, followUpJobCardId?, deliveryJobCardId?}`. | TRANSACTION-STRUCTURAL (same `created_at`; `JOB_APPROVED.client_action_id`). |
| P24 | Pair approve (SUPERSEDED close) | `applyPairCardTransition` `:7180-7199` | Pair intent. | Pair locks. | none on the visit; child offers per P07/P04. | OPEN request → `SUPERSEDED` (`:7183-7198`). | `JOB_APPROVED` + `JOB_CHANGE_REQUEST_RESOLVED` metadata `{"requestId":"<uuid>","resolution":"SUPERSEDED","linkedJobCardId":null}` — no `client_action_id`. | Receipt with `linkedSaleJobCardId`/`deliveryJobCardId`/`followUpJobCardId`. | TRANSACTION-STRUCTURAL |

**Writers that are NOT application paths** (excluded from the table, listed for completeness):
`server/src/modules/demo-data/repository.ts:479,475,469,421,423,420` (demo purge / lock helpers),
`server/src/modules/backup/restore/postgres.ts:20` (restore table list),
`server/src/modules/auth/setup.ts:245` and `demo-data/repository.ts:1247` (seed / demo `job_card_assignment_history` inserts).
No other module writes either table — verified by grepping `job_card_assignment_offers`, `job_card_change_requests`,
`job_card_assignment_history` across `server/src` (see §3).

---

## 2. Answers A–F

### A. Is `job_card_assignment_offers.assignment_history_id` ever written non-null?

**No — never, in any code path.** The column exists (`065_job_card_assignment_offers.sql:38`) and is
declared nullable with no FK, but every writer supplies `NULL`:

| Writer | Line | Value |
|---|---|---|
| `PostgresJobCardTransaction.insertAssignmentOffer` | `server/src/modules/job-cards/repository.ts:4355-4391` (param bound at `:4386`) | whatever the caller passes |
| caller `openAssignmentOffer` | `server/src/modules/job-cards/service.ts:1401` | `assignmentHistoryId: null` |
| caller `acceptAssignmentProposal` | `server/src/modules/job-cards/service.ts:5990` | `assignmentHistoryId: null` |
| offboarding raw INSERT | `server/src/modules/people/offboarding.ts:822-836` | literal `NULL` in the `VALUES` list (`:827`) |

Grep evidence (`assignment_history_id|assignmentHistoryId` over `server/src`, excluding migrations)
returns only: the type/column plumbing (`repository.ts:988, 1378, 2662, 2679, 2695, 4362, 4380, 4386`),
the two `null` literals in `service.ts` (`:1401`, `:5990`), and the `NULL` in `offboarding.ts:827`.
Migrations contain only the `CREATE TABLE` column (`065…:38`).

**Consequence:** the offer→assignment-history link is *never* populated, so
`job_card_assignment_offers.assignment_history_id` carries **zero** causal information today. The
`assignment_history.activity_id` direction (history → activity) *is* populated for the
`PATCH_REASSIGN` path (`service.ts:4563-4569`) and the `OFFBOARDING` path
(`offboarding.ts:729-735`), and is `NULL` for creation rows (`repository.ts:4081-4087`).

### B. Which activity inserts set `client_action_id`?

`appendActivity` writes `client_action_id` only when the caller supplies it
(`server/src/modules/job-cards/repository.ts:3626-3637`, param `input.clientActionId ?? null`).

| Path | Activity | `client_action_id` |
|---|---|---|
| P01 create | `JOB_CREATED` `service.ts:2054` | **set** |
| P01 | `JOB_ASSIGNMENT_OFFER_OPENED` `service.ts:1416-1427` | **NULL** |
| P01 (compound close) | `JOB_ASSIGNMENT_OFFER_WITHDRAWN` `service.ts:1440-1446` | **NULL** |
| P02 product delivery | `JOB_CREATED` `:3109` | **set** |
| P02 | `JOB_ASSIGNMENT_OFFER_OPENED` `:1416` | **NULL** |
| P03/P04 sale delivery | `JOB_CREATED` on delivery card `:2971` | **set** |
| P03/P04 | `SALE_DELIVERY_CREATED` on sale `:3004` | **set** |
| P03/P04 | `JOB_ASSIGNMENT_OFFER_OPENED` `:1416` | **NULL** |
| P05/P06/P07 follow-up child | `JOB_CREATED` `:3520` | **set** |
| P05–P08 | `JOB_ASSIGNMENT_OFFER_OPENED` `:1416` | **NULL** |
| P09/P10 PATCH | `JOB_ASSIGNED` `:4404-4408` | **NULL** (not passed) |
| P09/P10 | `JOB_FIELDS_UPDATED` `:4426-4434` | **NULL** |
| P09/P10 | `JOB_ASSIGNMENT_OFFER_WITHDRAWN` `:1494-1500` | **NULL** |
| P09/P10 | `JOB_ASSIGNMENT_OFFER_OPENED` `:1416` | **NULL** |
| P11 reoffer | `JOB_ASSIGNMENT_OFFER_EXPIRED` `:5743-5753` | **NULL** |
| P11 | `JOB_ASSIGNMENT_OFFER_OPENED` `:1416` | **NULL** |
| P12 accept proposal | `JOB_FIELDS_UPDATED` `:5946-5958` | **NULL** |
| P12 | `JOB_ACCEPTED` `:6003-6017` | **set** (`:6008`) |
| P13 offboarding | `JOB_ASSIGNED` `offboarding.ts:718-725` | **derived**: `"<clientActionId>:job:<jobCardId>"` |
| P13 | `JOB_ASSIGNMENT_OFFER_WITHDRAWN` / `_OPENED` `offboarding.ts:876-884` | **derived**: `"<clientActionId>:<resourceKeySuffix>"` |
| P14 expiry worker | `JOB_ASSIGNMENT_OFFER_EXPIRED` `:307-313` | **NULL** (no caller value; `actor_id` also `NULL`) |
| P15/P16/P17 accept/decline/release | the command activity `:7894-7903` | **set** (`:7899`) |
| P18 cancel | `JOB_CANCELLED` `:7894-7903` | **set** |
| P18/P19/P23/P24 | `JOB_CHANGE_REQUEST_RESOLVED` `:7812-7818`, `:1800-1808`, `:7191-7197` | **NULL** |
| P18/P19 | `JOB_ASSIGNMENT_OFFER_WITHDRAWN` `:1494-1500` | **NULL** |
| P19 invalidate | `JOB_INVALIDATED` `:1818-1831` | **set** |
| P20 create request | `JOB_CHANGE_REQUESTED` `:5459-5470` | **set** |
| P21 resolve standalone | `JOB_CHANGE_REQUEST_RESOLVED` `:1302-1313` | **set** (via `:1307`, from `:5564`) |
| P22 resolve inside PATCH | `JOB_CHANGE_REQUEST_RESOLVED` `:1302-1313` | **NULL** (`input.clientActionId` omitted at `:4511-4517`) |

Summary: **every `JOB_ASSIGNMENT_OFFER_*` activity and every side-effect
`JOB_CHANGE_REQUEST_RESOLVED` is written without `client_action_id`.** Only the primary command
activity carries it. This means `client_action_id` can only group the *command* row with its
offer/CR side rows via the shared `created_at`, never directly.

### C. Do `processed_actions` / critical-action receipts persist the response payload (e.g. `offerId`)?

**Yes.** Table definition (`server/src/db/migrations/002_delivery_tracer.sql:196-216`):

```sql
CREATE TABLE processed_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  user_id UUID NOT NULL,
  client_action_id VARCHAR(255) NOT NULL CHECK (length(trim(client_action_id)) > 0),
  operation_key VARCHAR(100) NOT NULL CHECK (length(trim(operation_key)) > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'completed', 'failed')),
  status_code INTEGER,
  response_body JSONB,
  error_code VARCHAR(50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  UNIQUE (organization_id, user_id, client_action_id, operation_key),
  ...
);
```

Write (`server/src/db/critical-action.ts:193-199`):

```sql
UPDATE processed_actions
   SET status = 'completed', status_code = 200, response_body = $2, completed_at = NOW()
 WHERE id = $1
```

`request_hash` is also stored (`critical-action.ts:158-164`, column added by later migration and
selected at `repository.ts:5557-5563`). The lifecycle path writes the same row
(`repository.ts:5766-5769`).

What each receipt actually contains:

| Path | `operationKey` | `response_body` fields |
|---|---|---|
| P01 | `JOB_CREATE` | `jobCardId` — no offerId |
| P02 | `PRODUCT_DELIVERY_CREATE` | `jobCardId`, `version` — no offerId |
| P03/P04/P06/P07/P08/P15–P19/P23/P24 | `JOB_APPROVE:<id>` / `JOB_CANCEL:<id>` / `JOB_DECLINE_ASSIGNMENT:<id>` / … | `jobCardId`, `evaluatedAt`, optional `followUpJobCardId`, `linkedSaleJobCardId`, `deliveryJobCardId`, `submitLocationComparison` (`service.ts:8090-8097`, `types.ts:1265-1285`) — **no offerId** |
| P05 | `JOB_FOLLOW_UP_CREATE:<sourceId>` | `jobCardId` — no offerId |
| P11 | `JOB_ASSIGNMENT_REOFFER:<id>` | `jobCardId`, **`offerId`** (new offer), `acceptanceDueAt`, `urgentReason` (`service.ts:5792-5797`) |
| P12 | `JOB_ASSIGNMENT_ACCEPT_PROPOSAL:<id>` | `jobCardId`, **`offerId`** (new `PROPOSAL_ACCEPTED` offer), `scheduledAt`, `scheduledEndsAt` (`service.ts:6028-6034`) |
| P20 | `JOB_CHANGE_REQUEST_CREATE:<id>` | `jobCardId`, **`changeRequestId`**, `requestedAt` (`service.ts:5483-5487`) |
| P21 | `JOB_CHANGE_REQUEST_RESOLVE:<crId>` | `jobCardId`, **`changeRequestId`**, `resolution`, `resolvedAt` (`service.ts:5567-5572`) |
| P09/P10/P22 (PATCH) | — | **no receipt exists at all** (`executeTransaction`, `repository.ts:6538-6556`) |

So `offerId` is persisted **only** for reoffer and accept-proposal. `changeRequestId` only for the two
dedicated change-request commands. No receipt ever contains both a source case id and a result id.

### D. Can any writer insert an offer whose `opened_at` is earlier than an already-committed offer on the same job?

Canonical ordering is `ORDER BY opened_at DESC, id DESC` (`repository.ts:4345-4350`), and
`nextAssignmentOfferOpenedAt` returns `max(requestTime, latest.openedAt + 1 ms)`
(`server/src/modules/job-cards/assignment-offer-policy.ts:142-150`).

**Via `openAssignmentOffer` — no.** Every caller of that helper reads the latest offer under the
JobCard `FOR UPDATE` lock and passes it through `nextAssignmentOfferOpenedAt`
(`service.ts:1361-1366`). Because the job row is locked by every producer (P01 `:2006` create-in-tx,
P02 `:3078`, P03/P04 `:7718`, P05–P08 `:3462`, P09/P10 `:3952`, P11 `:5671`), the `latest` read cannot
be overtaken inside the transaction. Callers: `service.ts:2073, 2992, 3130, 3540, 4592, 5769`.

**Via `acceptAssignmentProposal` (P12) — a real residual gap.** It bypasses the helper:

```ts
const confirmedOffer = await tx.insertAssignmentOffer({
  ...,
  openedAt: requestTime,           // service.ts:5987
  openedReason: 'PROPOSAL_ACCEPTED',
```

`requestTime` is `this.now()` sampled at `service.ts:5835` — **before** the critical-action
transaction opens, i.e. before the JobCard lock is taken. It is **not** the 049 reservation instant
(compare `runLifecycle`, which uses `reserved.reservation.reservedAt` at `service.ts:7528`) and it is
not passed through `nextAssignmentOfferOpenedAt`. The precondition `latest.id !== offerId → 409`
(`:5874-5881`) blocks a competing *different* offer, so a strictly later committed offer is caught.
What is **not** caught is a tie: if a previously committed offer on the same job has
`opened_at` exactly equal to this millisecond (possible, because `openAssignmentOffer` may store
`latest + 1 ms`, which can be in the future of a same-millisecond service clock), `id DESC` decides
between two UUIDs, and the brand-new `ACCEPTED` offer can sort **below** the older
`DECLINED`/`RELEASED` row. `getLatestAssignmentOffer` — used by the detail presenter, the
needs-action list and the `withdrawOpenAssignmentOffer` guard — would then return the wrong row.

**Via offboarding (P13) — a real gap, no monotonic guard at all.** `appendAssignmentOfferEffect`
takes `openedAt = this.now()` (`server/src/modules/people/offboarding.ts:785`) and inserts it
verbatim (`:822-836`). It never calls `getLatestAssignmentOffer` and never applies
`nextAssignmentOfferOpenedAt`, so it cannot detect (and will not bump above) an existing offer whose
`opened_at` is later than the current service clock — reachable through the `latest + 1 ms` bump
above, or through clock skew between application instances. A regressed `opened_at` would make the
offboarding offer non-latest, and `withdrawOpenAssignmentOffer`'s "latest only" guard
(`service.ts:1480-1481`) would then no-op on it.

**049 reservation instant as `opened_at`:** only `runLifecycle` uses the reservation instant as
business time (`service.ts:7528`), and it feeds that into `openAssignmentOffer` → still monotonic.
No path writes the reservation instant into `opened_at` directly.

### E. Web client recovery actions — which request bodies, and do they carry the source offer id / change request id?

File: `web/src/jobs/ManagerRecoveryDrawer.tsx`. Transport helpers in `web/src/jobs/jobs-api.ts`.

| Drawer action | Call site | API fn (file:line) | Request body | Carries source offer id? | Carries change-request id? |
|---|---|---|---|---|---|
| `ACCEPT_PROPOSED_TIME` | `runAcceptProposedTime` `:1336-1358` | `acceptAssignmentProposal` `jobs-api.ts:2688-2713` | `{clientActionId, expectedVersion, offerId: offer.id}` (`:1342-1346`) | **YES — `offerId`** (the declined/released proposal offer) | no |
| `RESCHEDULE` | `runReschedule` `:1360-1417` | `patchJobCard` `jobs-api.ts:2079-2091` | `{expectedVersion, scheduledAt, dueDate?, deadlineExtensionReason?, pastStartAcknowledgement?, changeRequestResolution?:{changeRequestId, resolution:'RESCHEDULED'}}` (`:1361-1382`) | no | **conditional** — only when the "close the request too" checkbox is ticked (`rescheduleResolveCr && changeRequest`, `:1377-1382`) |
| `REASSIGN_KEEP_TIME` | `runReassignKeepTime` `:1419-1465` | `patchJobCard` | `{expectedVersion, assignedTo, pastStartAcknowledgement?}` (`:1420-1424`) | no | **no** — this action can never resolve a request |
| `REASSIGN_AND_RESCHEDULE` | `runTransfer` `:1467-1515` | `patchJobCard` | `{expectedVersion, assignedTo, scheduledAt, deadlineExtensionReason?, pastStartAcknowledgement?, changeRequestResolution?{changeRequestId, resolution:'RESCHEDULED'}}` (`:1468-1480`) | no | **conditional** (`transferResolveCr && changeRequest`, `:1475-1480`) |
| `REOFFER` | `runReoffer` `:1517-1544` | `reofferAssignment` `jobs-api.ts:2655-2672` | `{clientActionId, expectedVersion, pastStartAcknowledgement?}` (`:1522-1526`) | **no** | **no** |
| `CORRECT` (+ optional closure) | `runCorrect` `:1566-1663` | `patchJobCard` | `{expectedVersion, title, description, priority, engagementKind?, customerId?, changeRequestResolution?{changeRequestId, resolution:'CORRECTED', note}}` (`:1621-1641`) | no | **conditional** (`isConfirmedClosure`, `:1632-1640`) |
| `REJECT_CHANGE_REQUEST` | `runResolveRequest('REJECTED')` `:1665-1692`, dispatched `:1863-1865` | `resolveChangeRequest` `jobs-api.ts:2280-2305` | `{clientActionId, resolution:'REJECTED', note}` (`:1674-1678`) | no | **YES — in the URL path** `/:id/change-requests/:requestId/resolve` |
| `ACKNOWLEDGED_ONLY` | `runResolveRequest('ACKNOWLEDGED_ONLY')` `:1665-1692`, dispatched `:1866-1868` | `resolveChangeRequest` | `{clientActionId, resolution:'ACKNOWLEDGED_ONLY', note}` | no | **YES — in the URL path** |
| `CANCEL` | `runCancel` `:1694-1730` | `cancelJobCard` `jobs-api.ts:2783-2793` | `{clientActionId, expectedVersion, cancelReason, followUpContinuity?}` (`:1709-1714`) | **no** | **no** — the server closes the open request implicitly (`service.ts:7800-7819`) |

`PatchJobCardInput` (`jobs-api.ts:728-755`) has **no `clientActionId`** and **no `offerId`** field, so
the three PATCH-based recovery actions are not idempotent and cannot name a source offer.

Net: the only recovery actions that name a source case are
(a) accept-proposal (names the source offer in the body) and
(b) reject/acknowledge (name the change request in the URL) and
(c) the optional `changeRequestResolution` opt-in on RESCHEDULE / REASSIGN_AND_RESCHEDULE / CORRECT.
REOFFER, REASSIGN_KEEP_TIME, plain RESCHEDULE and CANCEL name nothing.

### F. Open-offer-producing paths reachable while the job has an OPEN change request, and same-transaction resolution

An OPEN request requires an active (non-terminal) job (`service.ts:5434-5440`) and the acting STAFF
member to be the assignee (`:5424`). A `NEW` job with an OPEN offer satisfies both, so **an OPEN offer
and an OPEN change request can coexist on one job**. Reachability per producer:

| Producer | Same job? | Can run with an OPEN request? | Resolves the request in the same transaction? |
|---|---|---|---|
| P01 `CREATE` (`service.ts:2073`) | new job | n/a — the job is created in this tx, it cannot already hold a request | n/a |
| P02 `CREATE` (`:3130`) | new job | n/a | n/a |
| P03/P04 `SALE_APPROVAL` (`:2992`) | new delivery job | n/a | n/a (the **sale's** request is closed `SUPERSEDED` by APPROVE at `:7800`/`:7183`, but that is the sale card, not the delivery card) |
| P05 `FOLLOW_UP_CREATE` (`:3540`) | new child job | n/a | n/a |
| P06/P07 `APPROVE_FOLLOW_UP` (`:3540` via `:3372`) | new child job | n/a | n/a (parent request closed `SUPERSEDED` at `:7800-7819` / `:7183-7198`) |
| P08 `CANCEL_REPLACEMENT` (`:3540` via `:8071`) | new replacement job | n/a | n/a (the **cancelled** card's request is closed `CANCELLED` at `:7802-7808`) |
| **P09/P10 `REASSIGN`/`RESCHEDULE`** (`:4592`) | **yes** | **yes** | **Only when the client sends `changeRequestResolution`** (`:4510-4519`); otherwise the request stays OPEN. Resolve runs *before* the offer pair (`:4510` then `:4585`). |
| **P11 `REOFFER`** (`:5769`) | **yes** | **yes** | **NO.** `reofferAssignment` has no `changeRequestResolution` input at all (`handlers.ts:198-200`; `service.ts:5636-5807` contains no `closeOpenChangeRequest`/`resolveOpenChangeRequest`). |
| **P12 `PROPOSAL_ACCEPTED`** (`:5983`) | **yes** | **yes** | **NO.** `acceptAssignmentProposal` (`:5817-6044`) never touches `job_card_change_requests`. |
| **P13 `OFFBOARDING_TRANSFER`** | **yes** | **yes** | **NO.** `offboarding.ts` has no change-request code (grep for `change_request`/`changeRequest` in that file returns nothing). |

So: three of the four same-job producers (**REOFFER**, **PROPOSAL_ACCEPTED**, **OFFBOARDING_TRANSFER**)
can produce a fresh offer while leaving the Staff member's request OPEN, with no persisted link back
to that request other than the shared transaction. Only the PATCH producer can resolve it, and only
when the manager explicitly opts in in the UI.

---

## 3. Evidence (paths, commands, key output)

Repository state:

```
$ git log --oneline -3
dab1ebe Merge pull request #556 from emrahozcelik/codex/rescue-005c1-history
f976268 test(server): use historical Havana DST fold
875a041 Merge remote-tracking branch 'origin/main' into codex/rescue-005c1-history
$ git status --short        # empty output
```

Exhaustive writer discovery:

```
$ grep -rn "insertAssignmentOffer|closeAssignmentOffer|openAssignmentOffer|appendAssignmentHistory|resolveOpenChangeRequest|insertChangeRequest|closeChangeRequest" server/src
service.ts:1285,1334,1394,1482,2073,2992,3130,3540,4564,4592,5449,5725,5769,5983,7747
assignment-offer-expiry-worker.ts:192,201,260
repository.ts:1261,1325,1351,1371,1400,1432,4137,4275,4318,4355,4394,4446

$ grep -rn "job_card_assignment_offers" server/src --include=*.ts   # non-read hits
modules/people/offboarding.ts:804  (UPDATE … state='OPEN' → WITHDRAWN)
modules/people/offboarding.ts:823  (INSERT … 'OFFBOARDING_TRANSFER')
modules/job-cards/repository.ts:4378 (INSERT … insertAssignmentOffer)
modules/job-cards/repository.ts:4410 (UPDATE … closeAssignmentOffer)
modules/job-cards/repository.ts:4434 (UPDATE … markAssignmentOfferProposalAccepted)
modules/demo-data/repository.ts:166,203,421,479  (demo purge / locks)

$ grep -rn "job_card_change_requests" server/src --include=*.ts  # non-read hits
modules/job-cards/repository.ts:4288 (INSERT insertChangeRequest)
modules/job-cards/repository.ts:4308 (UPDATE closeOpenChangeRequest)
modules/job-cards/repository.ts:4331 (UPDATE resolveOpenChangeRequest)
modules/demo-data/repository.ts:165,420,475  (demo purge / locks)

$ grep -rn "closeOpenChangeRequest|resolveOpenChangeRequest|resolveChangeRequestInTransaction|getChangeRequestForUpdate" server/src/modules --include=*.ts | grep -v repository.ts
service.ts:1255,1268,1285,1792,4195,4511,5441,5558,7183,7802
```

Documented contract corroboration: `SERVORA_MED_API_DRAFT.md:1650-1660` specifies exactly the
`JOB_ACCEPTED` metadata `{ via: 'TIME_PROPOSAL', offerId: <new offer>, proposalOfferId, proposerId }`
that P12 writes.

Existing reader that encodes the only persisted causal join (RESCUE-005/C1):
`server/src/modules/job-cards/intervention-history-repository.ts:260-286` —
`association` CTE joins `job_card_activity_logs` (`event_type='JOB_ACCEPTED'`,
`metadata->>'via'='TIME_PROPOSAL'`, `metadata->>'proposalOfferId' = source offer id`,
`actor_id = proposal_accepted_by`, `metadata->>'proposerId' = assignee_user_id`) to the successor
offer with `opened_reason='PROPOSAL_ACCEPTED'`, `s.id = (metadata->>'offerId')::uuid`,
`opened_at = proposal_accepted_at`, `opened_by = proposal_accepted_by`. It returns
`successorOfferId` only when `count(DISTINCT s.id) = 1`. For `CHANGE_REQUEST` episodes it
hard-codes `'successorOfferId', NULL` (`:316-322`) — i.e. the codebase itself has **no** persisted
request→offer link.

---

## 4. Not done / open

- Nothing was blocked; every path in the task list was traced to a concrete writer.
- I did **not** run the test suite or a database, so all statements are static-analysis of source +
  migrations at `dab1ebe`. No row counts or live data were inspected (read-only task, no DB access
  attempted).
- `runPairLifecycle`'s per-participant `job_card_lifecycle_intents` rows
  (`repository.ts:5707-5717`) were noted but not enumerated per command; they carry the same
  `reserved_at`/`request_hash` as the anchor and add no new causal field.
- The lateness/overdue reminder workers (`lateness-alert-worker.ts`, `overdue-reminder-worker.ts`)
  only **read** `getOpenChangeRequest` (`:226, 283, 349, 171`) to suppress notifications; they write
  no offer or request row and are excluded.
- `meeting-details` / `delivery-item` / `sale-item` patches were checked and never touch either table.

## 5. Risks / notes

1. **`assignment_history_id` is dead weight.** The column is documented as an optional link
   (`065…:35-38`) but no producer has ever populated it. Any downstream design that assumes it links
   an offer to a reassignment will silently see `NULL` everywhere.
2. **PATCH is not idempotent.** `service.patch` runs through `executeTransaction`
   (`repository.ts:6538-6556`) with no `clientActionId` and no `processed_actions` row, while it
   *opens and closes offers* (`service.ts:4585-4601`). A retried PATCH (network retry, double-click,
   ambiguous timeout) creates a second offer and a second `WITHDRAWN` history row. Every other
   offer-producing path is idempotent. This is the largest correctness asymmetry found.
3. **The offer→offer causal link is nowhere explicit.** For reassign/reschedule/reoffer/offboarding
   the only evidence is "two `JOB_ASSIGNMENT_OFFER_*` activities in one transaction". Because
   `created_at` defaults to `NOW()` (transaction start) that grouping is reliable, but it is
   *transaction-structural*, not a stored reference — any future split of those transactions (or a
   move to a different isolation/retry model) destroys it.
4. **P12 (`acceptAssignmentProposal`) can produce a non-canonical "latest" offer** in a
   same-millisecond tie, because it inserts `opened_at = requestTime` sampled before the lock
   (`service.ts:5835, 5987`) instead of `nextAssignmentOfferOpenedAt`.
5. **P13 (offboarding) inserts `opened_at` with no monotonic guard at all**
   (`offboarding.ts:785, 822-836`) and its withdrawal `UPDATE … WHERE state='OPEN'`
   (`:803-810`) is not scoped to the offboarded assignee, so it can close an OPEN offer that was
   addressed to a different, still-active Staff member and stamp it `OFFBOARDING_TRANSFER`.
6. **`client_action_id` never appears on offer side-effect rows** (see B). Grouping a command with
   its offer rows therefore relies entirely on `created_at` equality; the one exception is the
   offboarding path, which uses a *derived* `"<id>:<suffix>"` value that is not comparable to a raw
   `client_action_id`.
7. **P22 (resolve inside PATCH) writes `JOB_CHANGE_REQUEST_RESOLVED` with `client_action_id = NULL`**
   even though the surrounding command is a manager decision, because PATCH carries no
   `clientActionId` at all — a consequence of (2).
