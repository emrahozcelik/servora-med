# Proposal — refresh automatically when no draft is open (clean-state auto-refresh)

- Date: 2026-12-09
- Status: **ACCEPTED as [`UI-010`](../../DECISIONS.md#ui-010-clean-state-auto-refresh-and-protected-edit-sessions) (owner, 2026-12-10); Slice 1 implementation authorized 2026-12-10 (contract §8).** Owner design review 2026-12-10: architecture and the `F40` pilot accepted; mandatory rules R-1..R-7 (§4.1).
- Pilot surface (owner, 2026-12-09): the active `F40` `ManagerRecoveryDrawer` on `/jobs/:id`. Not `F39` `AssignmentTransferForm`: the routed App cannot mount it ([#649](https://github.com/emrahozcelik/servora-med/pull/649), latent consistency fix).
- Proposed record: `UI-010` (UI decision; not an ENG record, because it changes user-visible behaviour and needs no new infrastructure).
- Builds on: [ARC-001](../../DECISIONS.md#arc-001-jobcard-concurrency-and-command-idempotency) ("UI must reconcile and explain stale-version conflicts"), the Weekly Report V1 Slice 2 remediation **F-2** rule in `DECISIONS.md` (clean form hydrates, dirty form keeps its draft, explicit reload), and [UI-007](../../DECISIONS.md#ui-007-screen-principles-screen-types-and-decision-form-surface) (stale stays distinct from loaded/failed).

## 1. Owner intent

When another session changes a record, the screen should not ask the user to press a button unless the user has something to lose.

- **No open draft:** load the latest record automatically and say so briefly.
- **Open draft:** keep the draft, explain the conflict, and let the user reload explicitly, as today.
- **Never** reload the whole browser window.

## 2. What already exists (source read, `origin/main` `788b8d8`)

All `file:line` references below were re-checked on `788b8d8` (2026-12-10); `JobDetail.tsx` and `ManagerRecoveryDrawer.tsx` are unchanged since `56f2896`.

The job detail page already follows most of this rule:

| Situation | Current behaviour | Source |
| --- | --- | --- |
| Realtime change while no record edit is open | Silent canonical reload (`requestRealtimeDrain`) | `web/src/JobDetail.tsx:2469-2477`, `:2714-2718` |
| Realtime change while the record editor is open | Draft kept; notice *"Bu iş başka bir oturumda güncellendi. Açık düzenlemeniz korunuyor."* + `En güncel bilgileri yükle` | `JobDetail.tsx:2470-2472`, `:4528-4532` |
| `409 VERSION_CONFLICT` on a page command | Latest record loaded; *"İş başka bir işlemle güncellendi. En güncel durum gösteriliyor."* | `JobDetail.tsx:2989-2993`, `:3507-3512`, `:3649-3656` |
| Drawer open state | Held only in `ManagerRecoverySection` (`drawerOpen`, `jobs/ManagerRecoverySection.tsx:312-318`, `:326-345`); `JobDetail` cannot see it | — |
| Conflict inside an open drawer (manager recovery `F40`; transfer `F39` is not mounted by the routed App) | Drawer locks with *"İş başka bir işlemle güncellendi. Devam etmek için güncel bilgileri inceleyip formu yeniden açın."* + `En güncel bilgileri yükle`, which closes the drawer (see `G-d`) | `jobs/ManagerRecoveryDrawer.tsx:210`, `:589-596`, `:1221-1232`; `jobs/AssignmentTransferForm.tsx:43`. A drawer mutation conflict sets `refreshRequired` and clears the intent key (`:1306-1315`, `:1299`); an ambiguous outcome closes the drawer and reports an unknown outcome without retry (`:1292-1297`) |
| Weekly report editor | Same rule, accepted as F-2 | `DECISIONS.md` Weekly Report Slice 2 remediation |

So the proposal is mostly **codifying an existing pattern as one cross-screen rule**, plus closing the gaps below.

## 3. Gaps found (source reading; `G-a`, `G-b` and `G-d` reproduced with two sessions on 2026-12-10, §7)

| ID | Gap | Effect |
| --- | --- | --- |
| `G-a` | `realtimeStale` is set while the editor is open, but closing the editor (`Vazgeç`, `JobDetail.tsx:4478-4486`) does not trigger a reload. No effect re-runs the drain when `editing` becomes false. | After the user cancels, the notice *"Açık düzenlemeniz korunuyor"* stays although no edit is open, and the user still has to press the button. |
| `G-b` | The same notice is used when a background read fails (`setRealtimeStale(true)` in the drain error paths, e.g. `:2497`, `:2507`, `:2545`, `:3342`). | The text promises a kept draft when there is none, and does not say the update could not be loaded. |
| `G-c` | Other detail and list screens have not been audited against this rule. | Unknown; to be inventoried in the slice plan. |
| `G-d` | **Main gap.** The page reloads in the background whenever its own record editor is closed (`reconcileRealtimeTruth`, `JobDetail.tsx:2469-2477` checks only `editing`). An open drawer is not counted as an open edit, so the new record is applied underneath it. `ManagerRecoveryDrawer` then sees a different version from the one it reviewed (`reviewedJob`, `:314`; `sameRecordSnapshot`, `:589-596`) and blocks itself. `En güncel bilgileri yükle` (`refreshFromConflict`, `:1221-1232`) reloads and then **closes** the drawer, so the manager's selections are lost. | When someone else changes the job while a manager is deciding in the drawer, the form looks broken; the only way on is to reopen it and choose everything again. |

`G-d` is the most likely cause of the case the owner reported; `G-a` is the same gap for the record editor. `G-a`, `G-b` and `G-d` are now reproduced with two independent browser sessions (§7); `G-c` stays an inventory item. The browser confirms that the drawer locks: its decision and note controls become disabled.

### Today and with the proposed rule (`F40`)

Today:

1. A manager is choosing in the recovery drawer; someone else changes the job.
2. The page loads the new record in the background and applies it under the open drawer.
3. The drawer locks (decision and note controls disabled): *"İş başka bir işlemle güncellendi… formu yeniden açın."*, and its primary button becomes `En güncel bilgileri yükle`.
4. `En güncel bilgileri yükle` closes the drawer and the selections are lost; the manager reopens it and chooses everything again.

With the proposed rule:

1. The drawer is open, so the change is not applied to the form. The form does not lock; the manager can keep choosing.
2. A note above the drawer says the job changed in another session, with `En güncel bilgileri yükle` next to it.
3. Pressing it keeps the drawer open: the latest record loads, the selections are kept and re-checked against it. Only a field that is no longer valid (for example the chosen staff member is no longer available, or the slot is taken) shows a warning.
4. Saving without pressing it still goes through the server's version check (ARC-001, unchanged). On a conflict, the latest record loads as in step 3, with the selections kept.
5. Closing the drawer applies the pending update to the page automatically; no button press is needed.

With no form open, the job detail already reloads by itself today; under the rule a short *"Güncel bilgiler yüklendi."* status is shown and the button does not appear.

**The button stays.** What changes is when it is needed (only while a form has something to lose) and what it does: *load = refresh and continue where you were* instead of *load = close the form and start again*.

## 4. Proposed rule (`UI-010` draft)

1. **Clean state** = no open edit session (R-6: open record editor, open form drawer or dialog with input), no unsaved change, and no command or request in flight. An open form drawer such as `ManagerRecoveryDrawer` starts a protected edit session when it opens, before the first change (closes `G-d`). The check uses the existing page state (`editing`, dirty flags, open drawer/dialog, `pending`/`uncertain`); it does not add a new framework.
2. In a clean state, a realtime or conflict signal reloads the canonical record automatically. The page shows a short status line (`role="status"`, not focus-stealing): *"Güncel bilgiler yüklendi."* (owner `A-2`, 2026-12-10).
3. In a dirty state, the draft is kept, the conflict is explained, and recovery stays the explicit `En güncel bilgileri yükle` action (ARC-001 / F-2). Pressing it loads the latest record **without closing the open form**, keeps the user's selections and re-validates them against the new record; only fields that are no longer valid show an error. No silent merge.
4. When the state becomes clean again (editor or drawer closed without saving), a pending stale signal triggers the automatic reload from rule 2 (closes `G-a`).
5. A failed background read is reported as a failed update with a retry action, never as a kept draft (closes `G-b`).
6. Never reload the browser window. Focus and scroll position stay where they are. Idempotency and retained `clientActionId` attempts are never rebound by a refresh (ARC-001).
7. Changed-field highlighting (for example *"Planlanan saat 14:00 → 16:00"*) is a later, separate work item (owner `A-3`, 2026-12-10); not part of `UI-010` slice 1.

### 4.1 Mandatory rules (owner design review, 2026-12-10)

These bind any implementation and are part of the proposed `UI-010` record.

| # | Rule | Where it meets today's code |
| --- | --- | --- |
| `R-1` | After a `VERSION_CONFLICT`, the latest record and the user's draft are reconciled. The mutation is **never resent automatically**; the user reviews and confirms again. | Drawer: conflict sets `refreshRequired`, clears the intent key (`ManagerRecoveryDrawer.tsx:1299`, `:1306-1315`). The reconciled draft gets a **new** intent key only on the user's new confirmation. |
| `R-2` | Three snapshots stay distinct: the **initial snapshot** the form was opened on, the **current canonical record**, and the **user's draft**. Fields the user did not change follow the canonical record; fields the user changed are kept. When the same field changed on both sides, the screen says so visibly (old, new and the user's value); it is never resolved silently. | Drawer keeps `reviewedJob` (initial, `:314`) and `job` (canonical prop); `sameRecordSnapshot` (`:589-596`) only detects a difference today, it does not reconcile fields. |
| `R-3` | An open edit session never holds back: authorization loss, a terminal status, offer validity (expired / not available) or the `JOB-015` recovery-risk evaluation. These apply immediately even while the draft is kept. | Access loss and terminal status come from the canonical read; offer validity errors (`ASSIGNMENT_PROPOSAL_EXPIRED`, `…_NOT_AVAILABLE`, `CHANGE_REQUEST_NOT_OPEN`, `:1310-1313`); risk refresh (`managerRiskRefresh`, `JobDetail.tsx:4394`). |
| `R-4` | An **ambiguous** outcome (network or server result unknown) is not a `VERSION_CONFLICT`. Under ARC-001 its original `clientActionId`, `expectedVersion` and payload are kept and never rebound by a refresh; only an explicit retry of the same attempt or a canonical read settles it. | `isAmbiguousMutationError` (`:1292-1297`) vs definitive errors (`jobs/mutation-attempt-error`); page mutation owner (`mutationOwner`, `JobDetail.tsx:2474`). |
| `R-5` | Races are covered: the form opens after a realtime read started; fast close and reopen; several invalidations in a row; an older response arriving late; navigation to another record. A late or foreign response never overwrites a newer canonical record or another record's draft. | Existing guards: `sessionLifetime` (`JobDetail.tsx:1890`, `:2020-2025`), `mutationEpoch` (`:2016`, `:2481-2514`), `mutationOwner` (`:2381`, `:2474`). |
| `R-6` | **Open edit session** and **dirty state** are separate concepts. Opening `F40` starts a protected edit session even with no change yet; dirty state only decides which fields R-2 keeps. | Today only `editing` (record editor) is an edit session; the drawer is invisible to `JobDetail` (§2). |
| `R-7` | If the decision the user selected is no longer possible on the latest record, **no other decision is selected automatically**; the selection is shown as unavailable with its reason and the user chooses again. | Matches the Connected Workflows gate ("do not automatically choose a replacement"); `selectDecision` clears the intent key (`:1207-1213`). |

### 4.2 Contracts that must be preserved

- **RESCUE canonical refresh:** `JOB-015` / [assignment recovery risk](../features/assignment-recovery-risk.md): D3B owns refresh and stale state; a receipt replay is never fresh risk.
- **Mutation epoch** (`mutationEpoch`, `JobDetail.tsx:2016`): a read started before a mutation never overwrites its result.
- **Session lifetime** (`sessionLifetime`, `JobDetail.tsx:1890`): work from a previous record or unmounted page is dropped.
- **Risk boundary:** `recoveryRisk.nextEvaluationAt` and the server's evaluation instant; the client never computes severity.
- **Committed receipt:** a page-owned confirmed receipt is not erased by a read failure or a refresh ([Connected Workflows UI gate](../features/connected-workflows-ui-acceptance.md)).

## 5. Proposed delivery

0. **Pre-implementation evidence (owner, 2026-12-10):** reproduce `G-d` on the active `F40` drawer with two independent sessions; verify `G-a` and `G-b` separately. Results: §7.
1. Owner accepts `UI-010`; it is added to `DECISIONS.md` with a link from ARC-001 and the F-2 rule. **Recording the decision does not authorize implementation**; implementation needs its own owner authorization.
2. Slice 1 (pilot, after the owner lifts the implementation HOLD): job detail with the `F40` `ManagerRecoveryDrawer` — `G-d`, `G-a` and `G-b`. Unit tests for clean/dirty transitions, plus UI-003 browser evidence: two sessions, a change in one, and the other in the clean, drawer-open, record-editing, after-refresh and after-close states.
3. Slice 2: inventory and align other screens (`G-c`) where they have realtime signals.

## 6. Owner decisions

| # | Question | Default if silent |
| --- | --- | --- |
| `A-1` | Accept rules 1–6 and R-1..R-7 as `UI-010` | Architecture and `F40` pilot accepted 2026-12-10; record pending |
| `A-2` | Wording of the automatic-refresh status line | **Decided 2026-12-10:** *"Güncel bilgiler yüklendi."* |
| `A-3` | Changed-field highlighting (rule 7) now or later | **Decided 2026-12-10:** later, separate work |

Boundaries (owner, 2026-12-10): `UI-010` record and implementation authorization stay separate. P-02 product implementation does not start before P-01 is complete. ENG scope is not widened. Production HOLD.

## 7. Pre-implementation evidence (2026-12-10)

Two independent browser sessions (A = MANAGER, B = ADMIN) against a real local
server, PostgreSQL 17 and realtime SSE, on product code identical to `main`
`788b8d8`; Chromium `390x844`. Details, script and screenshots:
[`docs/evidence/ui-010-auto-refresh/`](../evidence/ui-010-auto-refresh/README.md).

| Gap | Result |
| --- | --- |
| `G-d` | **Reproduced.** With *Talebi reddet* selected and a note typed in `F40`, B's change locks the drawer (controls disabled), shows its stale message and turns the primary button into `En güncel bilgileri yükle`; pressing it closes the drawer; reopening shows the default decision and an empty note. |
| `G-a` | **Reproduced.** After `Vazgeç` the notice *"Açık düzenlemeniz korunuyor"* stays and the new record is not loaded until the button is pressed. |
| `G-b` | **Reproduced.** A failed background read shows the same kept-draft notice with nothing open, and no failure text. |

Two identical runs. Not covered: the assignment-offer admission path, a drawer
submit that receives `409 VERSION_CONFLICT`, other viewports and engines.

## 8. Slice 1 implementation contract (authorized 2026-12-10)

Owner authorization 2026-12-10: implementation of Slice 1 may start. Scope: job
detail (`web/src/JobDetail.tsx`) and the `F40` drawer
(`web/src/jobs/ManagerRecoveryDrawer.tsx`, `ManagerRecoverySection.tsx`). No
server, API, schema or other-screen change (`G-c` stays later); `F39` is not
mounted and unchanged. Screen spec: UI-007 record detail; regions = page
feedback slot and the `F40` decision drawer; patterns `P-02` (decision surface)
and `P-01` (drawer footer); owned components unchanged; no new component.

**Clarification of §3 step 1–4.** While the drawer's record is out of date, the
drawer stays locked and its primary action stays `En güncel bilgileri yükle`, as
today: a submit against the old version could only conflict, and DESIGN.md
asks for a renewed review. What changes is that the reload happens **in place**
and keeps the draft, so locking no longer costs the user anything.

### Page (`JobDetail`)

- **P-1** The realtime stale state carries a reason: `deferred` (a change could
  not be applied because an edit or command is in progress: the `editing`
  branch of `reconcileRealtimeTruth` and the `hasPendingRealtimeInvalidation()`
  paths) or `failed` (every path where the canonical read failed or did not
  settle).
- **P-2** `deferred` keeps today's notice: *"Bu iş başka bir oturumda
  güncellendi. Açık düzenlemeniz korunuyor."* + `En güncel bilgileri yükle`.
  `failed` shows *"Güncel bilgiler yüklenemedi."* + `Tekrar dene` (same reload
  action); only when the record editor is open is *"Açık düzenlemeniz
  korunuyor."* added. Closes `G-b`.
- **P-3** When the page becomes clean (record editor closed, no pending or
  uncertain command, no committed-stale state, no mutation owned by this
  session) while the reason is `deferred`, the page runs the existing realtime
  drain once, automatically. Success clears the notice; failure becomes
  `failed`. Existing `sessionLifetime`, `mutationEpoch` and `mutationOwner`
  guards are reused, not bypassed. Closes `G-a`.
  The inline schedule form keeps its own draft and does not defer the
  authorized canonical read. It compares the reviewed start, latest start and
  draft, retains the entered reason and resolution preference, and requires an
  explicit save after reconciliation. A confirmed schedule write resets the
  form from the settled read or the command's response. See the
  [P2 verification](../evidence/ui-010-slice1/p2-review/README.md).
- **P-4** After a drain (automatic or the explicit button) commits a newer
  version than the one displayed, the slot shows *"Güncel bilgiler
  yüklendi."* (`A-2`) as a polite `role="status"`, info tone, no focus move. It
  is replaced by any later notice and cleared when the user starts a command or
  leaves the record.
- **P-5** The page keeps loading canonical truth while the `F40` drawer is open
  (R-3). It never closes, re-initializes or overwrites the drawer's draft.

### Drawer (`F40`)

- **D-1** Protected edit session (R-6): from open to close, a canonical change
  never re-initializes, closes or replaces the draft.
- **D-2** Out-of-date text: *"Bu iş başka bir işlemle güncellendi. Seçimleriniz
  korunuyor; devam etmek için en güncel bilgileri yükleyin."* (replaces *"…formu
  yeniden açın."*).
- **D-3** `En güncel bilgileri yükle` reloads in place: on success the drawer
  stays open, adopts the canonical record (D-4), clears the conflict state and
  the intent key (R-1: the next submit is a new confirmation with a new
  `clientActionId` and the new `expectedVersion`; nothing is resent
  automatically), and shows *"Güncel bilgiler yüklendi. Seçimlerinizi kontrol
  edip yeniden onaylayın."* (`role="status"`). Focus moves to the enabled
  submit, else the checked or first enabled decision. On failure the drawer
  stays locked with today's error.
- **D-4** Adoption (R-2) for record-derived drafts — reschedule time, transfer
  time, due date, correction title, description, engagement kind, customer and
  priority: a draft equal to the opening value follows the canonical value; a
  changed draft is kept; when both the user and the canonical record changed the
  same field, the draft is kept and the drawer lists the field names under
  *"Başka bir oturumda da değişen alanlar (sizin değeriniz korundu):"*.
  Server-derived requirements follow the canonical record and are never relaxed
  (reschedule reason stays required if it was). User-only drafts are kept
  (decision, notes, reasons, staff choices, close-request toggles, cancel
  continuity). A past-start acknowledgement is cleared (renewed review). The
  adopted record becomes the new opening snapshot.
- **D-5** If the adopted record no longer allows the selected decision, the
  existing rule clears it without choosing another (R-7) and the drawer shows
  *"Seçili karar artık geçerli değil. Güncel bilgileri inceleyip kararı yeniden
  seçin."*
- **D-6** An ambiguous outcome keeps today's path (close, unknown outcome, no
  retry); adoption never runs on it (R-4).
- **D-7** Races (R-5): adoption uses the record of the latest render after the
  reload settles; a reload that settles after close, reopen or navigation is
  ignored (existing `canonicalSeqRef` / `openRef` guards).

### Tests and evidence

Tests first (red before implementation): drawer — stale by a newer prop keeps
draft and reloads in place; `VERSION_CONFLICT` → reload → new `clientActionId`
and `expectedVersion`, no automatic resend; three-way adoption including a
same-field conflict; decision removed by the new record → no replacement;
ambiguous outcome unchanged; late reload after close ignored. Page — `G-a`
automatic drain after cancel; `G-b` failure text without the kept-draft claim
and retry; refreshed status after a clean drain; existing deferred notice while
editing. Existing tests that pin "reload closes the drawer" are updated, not
deleted. Evidence: the two-session probe in
[`docs/evidence/ui-010-auto-refresh/`](../evidence/ui-010-auto-refresh/README.md)
re-run on the implementation, UI-003 viewports for the changed drawer and page
states, and an independent visual review.

## 9. Legacy record editor access and follow-up

Slice 1 checks read access on realtime invalidation while the separate record
editor in JobDetail is open. A canonical 403 or 404 clears the editor and
applies the terminal access state without a manual reload. When access remains
valid, the draft and its record snapshot stay in place. The queued record
update applies when the editor closes or the user requests a reload.

Full three-way reconciliation for these legacy forms is a separate UI-010
follow-up slice. Include the current `saveJobPatch` behavior that closes the
editor after refreshing on `VERSION_CONFLICT`. Reconcile the reviewed snapshot,
the latest canonical record and the local draft. Untouched fields should
follow the latest record, edited values should survive, and fields changed by
both sides should require review before the user confirms a new save. Keep
automatic resend disabled. The follow-up needs its own implementation approval.
