# Proposal — refresh automatically when no draft is open (clean-state auto-refresh)

- Date: 2026-12-09
- Status: **PROPOSAL — pending owner decision.** No code change, no `DECISIONS.md` change. **Product implementation HOLD** (owner, 2026-12-09).
- Pilot surface (owner, 2026-12-09): the active `F40` `ManagerRecoveryDrawer` on `/jobs/:id`. Not `F39` `AssignmentTransferForm`: the routed App cannot mount it ([#649](https://github.com/emrahozcelik/servora-med/pull/649), latent consistency fix).
- Proposed record: `UI-010` (UI decision; not an ENG record, because it changes user-visible behaviour and needs no new infrastructure).
- Builds on: [ARC-001](../../DECISIONS.md#arc-001-jobcard-concurrency-and-command-idempotency) ("UI must reconcile and explain stale-version conflicts"), the Weekly Report V1 Slice 2 remediation **F-2** rule in `DECISIONS.md` (clean form hydrates, dirty form keeps its draft, explicit reload), and [UI-007](../../DECISIONS.md#ui-007-screen-principles-screen-types-and-decision-form-surface) (stale stays distinct from loaded/failed).

## 1. Owner intent

When another session changes a record, the screen should not ask the user to press a button unless the user has something to lose.

- **No open draft:** load the latest record automatically and say so briefly.
- **Open draft:** keep the draft, explain the conflict, and let the user reload explicitly, as today.
- **Never** reload the whole browser window.

## 2. What already exists (source read, `origin/main` `56f2896`)

The job detail page already follows most of this rule:

| Situation | Current behaviour | Source |
| --- | --- | --- |
| Realtime change while no record edit is open | Silent canonical reload (`requestRealtimeDrain`) | `web/src/JobDetail.tsx:2469-2477`, `:2716` |
| Realtime change while the record editor is open | Draft kept; notice *"Bu iş başka bir oturumda güncellendi. Açık düzenlemeniz korunuyor."* + `En güncel bilgileri yükle` | `JobDetail.tsx:2470-2472`, `:4528-4532` |
| `409 VERSION_CONFLICT` on a page command | Latest record loaded; *"İş başka bir işlemle güncellendi. En güncel durum gösteriliyor."* | `JobDetail.tsx:2990`, `:3508`, `:3650` |
| Conflict inside an open drawer (manager recovery `F40`; transfer `F39` is not mounted by the routed App) | Drawer locks with *"İş başka bir işlemle güncellendi. Devam etmek için güncel bilgileri inceleyip formu yeniden açın."* + `En güncel bilgileri yükle`, which closes the drawer (see `G-d`) | `jobs/ManagerRecoveryDrawer.tsx:210`, `:589-596`, `:1221-1232`; `jobs/AssignmentTransferForm.tsx:43` |
| Weekly report editor | Same rule, accepted as F-2 | `DECISIONS.md` Weekly Report Slice 2 remediation |

So the proposal is mostly **codifying an existing pattern as one cross-screen rule**, plus closing the gaps below.

## 3. Gaps found (source-only; not yet reproduced in a browser)

| ID | Gap | Effect |
| --- | --- | --- |
| `G-a` | `realtimeStale` is set while the editor is open, but closing the editor (`Vazgeç`, `JobDetail.tsx:4478-4486`) does not trigger a reload. No effect re-runs the drain when `editing` becomes false. | After the user cancels, the notice *"Açık düzenlemeniz korunuyor"* stays although no edit is open, and the user still has to press the button. |
| `G-b` | The same notice is used when a background read fails (`setRealtimeStale(true)` in the drain error paths, e.g. `:2497`, `:2507`, `:2545`, `:3342`). | The text promises a kept draft when there is none, and does not say the update could not be loaded. |
| `G-c` | Other detail and list screens have not been audited against this rule. | Unknown; to be inventoried in the slice plan. |
| `G-d` | **Main gap.** The page reloads in the background whenever its own record editor is closed (`reconcileRealtimeTruth`, `JobDetail.tsx:2469-2477` checks only `editing`). An open drawer is not counted as an open edit, so the new record is applied underneath it. `ManagerRecoveryDrawer` then sees a different version from the one it reviewed (`reviewedJob`, `:314`; `sameRecordSnapshot`, `:589-596`) and blocks itself. `En güncel bilgileri yükle` (`refreshFromConflict`, `:1221-1232`) reloads and then **closes** the drawer, so the manager's selections are lost. | When someone else changes the job while a manager is deciding in the drawer, the form looks broken; the only way on is to reopen it and choose everything again. |

`G-d` is the most likely cause of the case the owner reported; `G-a` is the same gap for the record editor. All gaps are from source reading only. They have not yet been reproduced with a two-session browser test.

### Today and with the proposed rule (`F40`)

Today:

1. A manager is choosing in the recovery drawer; someone else changes the job.
2. The page loads the new record in the background and applies it under the open drawer.
3. The drawer locks: *"İş başka bir işlemle güncellendi… formu yeniden açın."*
4. `En güncel bilgileri yükle` closes the drawer and the selections are lost; the manager reopens it and chooses everything again.

With the proposed rule:

1. The drawer is open, so the change is not applied to the form. The form does not lock; the manager can keep choosing.
2. A note above the drawer says the job changed in another session, with `En güncel bilgileri yükle` next to it.
3. Pressing it keeps the drawer open: the latest record loads, the selections are kept and re-checked against it. Only a field that is no longer valid (for example the chosen staff member is no longer available, or the slot is taken) shows a warning.
4. Saving without pressing it still goes through the server's version check (ARC-001, unchanged). On a conflict, the latest record loads as in step 3, with the selections kept.
5. Closing the drawer applies the pending update to the page automatically; no button press is needed.

With no form open, the job detail already reloads by itself today; a short *"güncel bilgiler yüklendi"* status is shown and the button does not appear.

**The button stays.** What changes is when it is needed (only while a form has something to lose) and what it does: *load = refresh and continue where you were* instead of *load = close the form and start again*.

## 4. Proposed rule (`UI-010` draft)

1. **Clean state** = no open record editor, no open form drawer or dialog with input, no unsaved change, and no command or request in flight. An open form drawer such as `ManagerRecoveryDrawer` counts as an open edit even before the first change (closes `G-d`). The check uses the existing page state (`editing`, dirty flags, open drawer/dialog, `pending`/`uncertain`); it does not add a new framework.
2. In a clean state, a realtime or conflict signal reloads the canonical record automatically. The page shows a short status line (`role="status"`, not focus-stealing), for example *"Bu iş başka bir oturumda güncellendi; güncel bilgiler yüklendi."*
3. In a dirty state, the draft is kept, the conflict is explained, and recovery stays the explicit `En güncel bilgileri yükle` action (ARC-001 / F-2). Pressing it loads the latest record **without closing the open form**, keeps the user's selections and re-validates them against the new record; only fields that are no longer valid show an error. No silent merge.
4. When the state becomes clean again (editor or drawer closed without saving), a pending stale signal triggers the automatic reload from rule 2 (closes `G-a`).
5. A failed background read is reported as a failed update with a retry action, never as a kept draft (closes `G-b`).
6. Never reload the browser window. Focus and scroll position stay where they are. Idempotency and retained `clientActionId` attempts are never rebound by a refresh (ARC-001).
7. Optional, later and separate: highlight which fields changed (for example *"Planlanan saat 14:00 → 16:00"*).

## 5. Proposed delivery

1. Owner accepts or edits this proposal; `UI-010` is added to `DECISIONS.md` with a link from ARC-001 and the F-2 rule.
2. Slice 1 (pilot, after the owner lifts the implementation HOLD): job detail with the `F40` `ManagerRecoveryDrawer` — `G-d`, `G-a` and `G-b`. Unit tests for clean/dirty transitions, plus UI-003 browser evidence: two sessions, a change in one, and the other in the clean, drawer-open, record-editing, after-refresh and after-close states.
3. Slice 2: inventory and align other screens (`G-c`) where they have realtime signals.

## 6. Owner decisions

| # | Question | Default if silent |
| --- | --- | --- |
| `A-1` | Accept rules 1–6 as `UI-010` | Proposal stays open; current behaviour unchanged |
| `A-2` | Wording of the automatic-refresh status line | Use the draft in rule 2 |
| `A-3` | Changed-field highlighting (rule 7) now or later | Later, separate proposal |
