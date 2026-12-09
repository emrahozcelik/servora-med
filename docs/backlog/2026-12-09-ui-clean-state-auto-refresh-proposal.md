# Proposal — refresh automatically when no draft is open (clean-state auto-refresh)

- Date: 2026-12-09
- Status: **PROPOSAL — pending owner decision.** No code change, no `DECISIONS.md` change.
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
| Conflict inside an open drawer (transfer, manager recovery) | Draft kept; *"… formu yeniden açın."* + `En güncel bilgileri yükle` | `jobs/AssignmentTransferForm.tsx:43`, `jobs/ManagerRecoveryDrawer.tsx:210` |
| Weekly report editor | Same rule, accepted as F-2 | `DECISIONS.md` Weekly Report Slice 2 remediation |

So the proposal is mostly **codifying an existing pattern as one cross-screen rule**, plus closing the gaps below.

## 3. Gaps found (source-only; not yet reproduced in a browser)

| ID | Gap | Effect |
| --- | --- | --- |
| `G-a` | `realtimeStale` is set while the editor is open, but closing the editor (`Vazgeç`, `JobDetail.tsx:4478-4486`) does not trigger a reload. No effect re-runs the drain when `editing` becomes false. | After the user cancels, the notice *"Açık düzenlemeniz korunuyor"* stays although no edit is open, and the user still has to press the button. |
| `G-b` | The same notice is used when a background read fails (`setRealtimeStale(true)` in the drain error paths, e.g. `:2497`, `:2507`, `:2545`, `:3342`). | The text promises a kept draft when there is none, and does not say the update could not be loaded. |
| `G-c` | Other detail and list screens have not been audited against this rule. | Unknown; to be inventoried in the slice plan. |

`G-a` is the most likely cause of the case the owner reported ("the message appears and I have to refresh").

## 4. Proposed rule (`UI-010` draft)

1. **Clean state** = no open record editor, no open form drawer or dialog with input, no unsaved change, and no command or request in flight. The check uses the existing page state (`editing`, dirty flags, open drawer/dialog, `pending`/`uncertain`); it does not add a new framework.
2. In a clean state, a realtime or conflict signal reloads the canonical record automatically. The page shows a short status line (`role="status"`, not focus-stealing), for example *"Bu iş başka bir oturumda güncellendi; güncel bilgiler yüklendi."*
3. In a dirty state, the draft is kept, the conflict is explained, and recovery stays the explicit `En güncel bilgileri yükle` action (unchanged ARC-001 / F-2 behaviour). No silent merge.
4. When the state becomes clean again (editor or drawer closed without saving), a pending stale signal triggers the automatic reload from rule 2 (closes `G-a`).
5. A failed background read is reported as a failed update with a retry action, never as a kept draft (closes `G-b`).
6. Never reload the browser window. Focus and scroll position stay where they are. Idempotency and retained `clientActionId` attempts are never rebound by a refresh (ARC-001).
7. Optional, later and separate: highlight which fields changed (for example *"Planlanan saat 14:00 → 16:00"*).

## 5. Proposed delivery

1. Owner accepts or edits this proposal; `UI-010` is added to `DECISIONS.md` with a link from ARC-001 and the F-2 rule.
2. Slice 1: job detail only — `G-a` and `G-b`. Unit tests for clean/dirty transitions, plus UI-003 browser evidence: two sessions, a change in one, and the other in the clean, editing and after-cancel states.
3. Slice 2: inventory and align other screens (`G-c`) where they have realtime signals.

## 6. Owner decisions

| # | Question | Default if silent |
| --- | --- | --- |
| `A-1` | Accept rules 1–6 as `UI-010` | Proposal stays open; current behaviour unchanged |
| `A-2` | Wording of the automatic-refresh status line | Use the draft in rule 2 |
| `A-3` | Changed-field highlighting (rule 7) now or later | Later, separate proposal |
