# UI-GUARD-001 — Platform-wide unsaved-changes guard

Status: **phases 1–3 implemented in this PR; phases 4–6 pending.** The owner
accepted the approach on 2026-12-15, after the VISIT-SUBMIT-001 C research:
a single-route data-router shell plus one shared guard, delivered as a
separate PR. That acceptance is not a merge or deploy approval. The owner
review of the first head (`c339ba8`) accepted the router shell, the guard
approach and the dialog copy, and asked for four contract fixes before
merge; they are described in §2–§4 and evidenced in §7. The review of the
second head (`9c6f553`) found two edge cases, also fixed here: a back/forward
onto the history entry of a marked redirect, and a held leave with several
forms where one closed without saving.

## 1. Problem

Some input exists only in the browser page until it is saved: a meeting
result draft, a save in progress, or a save whose server answer was lost.
VISIT-SUBMIT-001 C (#710) protected reload and tab close with `beforeunload`.
It could not protect in-app navigation, because the app used `BrowserRouter`
and React Router's `useBlocker` works only inside a data router. The same
risk applies to customer, sale, delivery, weekly report and other edit forms.

## 2. Decision

- **Router shell.** `web/src/main.tsx` mounts
  `createBrowserRouter([{ path: '*', element: <UnsavedChangesProvider><App /></UnsavedChangesProvider> }])`
  with `RouterProvider`. All 49 `<Route>` definitions in `AppRouter.tsx` and
  `OperatorArea.tsx` stay unchanged as descendant routes. No loaders, actions or
  route modules are introduced.
- **One guard.** `web/src/navigation/unsaved-changes.tsx` owns:
  - the single router blocker (React Router allows one per router);
  - the browser `beforeunload` prompt;
  - the confirmation dialog.

  A form never blocks navigation itself.
- **Form API.** A form reports its state with
  `useUnsavedChanges(state, label, { sameRecord })`. `state` is one of:
  - `'dirty'`: unsaved input;
  - `'saving'`: a save request is in flight;
  - `'unconfirmed'`: the save's result is unknown and the exact replay is still pending;
  - `null`: nothing to protect.

  The hook returns:
  - `saved()`: the save succeeded. Protection drops and a navigation or
    sign-out held during the save continues;
  - `release()`: drops protection synchronously before a post-save redirect
    issued in the same event handler. It does not continue a held leave.

  Without a provider (component tests under `MemoryRouter`), the hook still
  protects reload and close through `beforeunload`.
- **Record.** A navigation is held when it leaves a registered form's record.
  The default record is the pathname plus the search string, because some
  screens are rebuilt when their query parameters change (for example the
  weekly report create screen is keyed by `periodStart` and `staffUserId` in
  `AppRouter.tsx`). A form whose record is only the pathname passes
  `sameRecord: samePathname`; the visit pilot does, because the job detail
  screen is keyed by `jobCardId` only.
- **System redirects.** Only a navigation whose state carries
  `bypassUnsavedChanges()` passes unconditionally. The access and module
  redirects in `AppRouter.tsx` and `OperatorArea.tsx` carry it. A REPLACE
  navigation is not an exemption by itself. The mark is stored in that
  history entry, so it applies only to the redirect itself: a browser
  back/forward (POP) onto the entry is the user's own navigation and is held.
- **Sign-out.** `useConfirmLeave()` sends the user's explicit "Oturumu kapat"
  through the same dialog (`App.tsx` `ProtectedShell`).

## 3. What is and is not held back

| Event | Behaviour |
| --- | --- |
| Link, `navigate()`, browser back/forward, PUSH, POP or REPLACE, that leaves a form's record | Dialog |
| A search-parameter change on a screen keyed by those parameters (default record) | Dialog |
| A search, hash or state change that stays in the record (for example on the visit pilot, `samePathname`) | Never held |
| Reload, tab close, address bar, cross-document back | Native `beforeunload` prompt |
| Explicit sign-out from the account menu or mobile menu | Dialog (sign-out copy) |
| System redirect marked with `bypassUnsavedChanges()` (access and module loss in `AppRouter.tsx`, unknown operator paths) | Never held |
| Forced session end or identity loss (`setUser(null)`, `onSessionEnded`, identity revalidation) | Never held; these reset the shell without routing |
| Browser back/forward onto the entry of a marked system redirect (for example `/` → `/jobs` after sign-in) | Dialog |
| A held leave when every form protecting at hold time reports `saved()` | The navigation or sign-out continues |
| A held leave when any form leaves another way (unmounts, turns read-only, loses access, clears its state, `release()`), even if another form saves later | Cancelled; the user stays and the dialog closes |

No security or access-loss path goes through the guard.

Page-owned URL canonicalisation (for example report and list filters with
`{ replace: true }`) is held under the default record. A phase 4 or 5 form on
such a screen must choose its record explicitly: `samePathname` when the
screen survives the change, or keep the default when it is rebuilt.

## 4. Dialog (UI-009 preflight)

- **Owned component.** `ConfirmationAction` (DESIGN.md "Popconfirm and confirmation
  dialogs": one command whose consequence must be confirmed). No new pattern,
  component, ARIA protocol or `window.confirm`.
- **Patterns.** P-01 (concrete Turkish action names, one primary) and P-02
  (decision surface, focus containment and restore).
- **Stacking.** The guard can open over a modal form drawer (z-index 100) and
  above drawer-owned confirmations (110). Its wrapper `.unsaved-changes-guard`
  raises its backdrop to 120. This follows the existing offboarding and
  manager-recovery precedent. Real-build RED→GREEN: before the fix, the form
  drawer's backdrop covered the dialog and its buttons could not be clicked.
- **Focus.** The safe choice is focused first; Escape means stay; Tab cycles
  inside the dialog; focus is restored on close.
- **Over another modal.** The guard can open over a dialog, drawer or panel
  that contains focus with a document `focusin` listener (`ConfirmationAction`,
  `ReasonDialog`, the command palette, the mobile menu drawer, the new-job menu
  and the notification panel). Each of those now yields to a modal dialog
  later in document order (`focusMovedToUpperModal` in `overlay-focus.ts`)
  instead of pulling focus back. Escape closes only the guard, and focus
  returns to the element that had it in the dialog beneath. Real-build
  RED→GREEN: before the fix, the command palette kept focus, Tab never
  reached the guard and Escape closed the palette instead.
- **Copy.** The context line shows the form label (for example "Görüşme sonucu").
  When several forms are open, the dialog shows the most severe state.

| State | Title | Description (navigation; sign-out says "Oturumu kapatırsanız") | Confirm (destructive) | Cancel (initial focus) |
| --- | --- | --- | --- | --- |
| dirty | Kaydedilmemiş değişiklikler var | Sayfadan ayrılırsanız kaydedilmemiş bilgileriniz kaybolacaktır. | Kaydetmeden ayrıl / Kaydetmeden oturumu kapat | Düzenlemeye devam et |
| saving | Kayıt devam ediyor | Sayfadan ayrılırsanız kaydın tamamlanıp tamamlanmadığını göremezsiniz. | Yine de ayrıl / Yine de oturumu kapat | Sayfada kal |
| unconfirmed | Kaydın sonucu doğrulanamadı | Sayfadan ayrılırsanız özgün kayıt isteğini bu sayfadan tekrar deneyemezsiniz. | Yine de ayrıl / Yine de oturumu kapat | Sayfada kal |

The owner accepted this copy on 2026-12-15. "Düzenlemeye devam et" also
appears on the visit page as the meeting draft action; the meaning matches.

## 5. Pilot: customer visit (phase 2)

`JobDetail.tsx` replaces the #710 local `beforeunload` effect with
`useUnsavedChanges(...)`. The label is "Görüşme sonucu" and the state maps as:

- `unconfirmed` while `meetingAttempt` is retained;
- `saving` while the draft is dirty and a save is pending;
- `dirty` while the draft is dirty.

The record is the job (`samePathname`). A confirmed meeting save calls
`saved()`, so a leave held during the save continues; an aborted or
superseded save does not. The VISIT-SUBMIT-001 A/B gate is unchanged.

## 6. Rollout

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Data-router shell and shared guard | This PR |
| 2 | Customer visit pilot, #710 protection moved to the shared guard | This PR |
| 3 | Staff, manager and operator regression, seven UI-003 modes | This PR |
| 4 | Weekly report, delivery attempt and contact forms (already track dirty state) | Pending |
| 5 | Other create/edit forms; each needs its own dirty tracking first | Pending |
| 6 | AGENTS.md / DESIGN.md rule: new forms report state through `useUnsavedChanges` | Pending (owner decision) |

Guidance for phases 4 and 5:

- A form calls `saved()` when its save succeeds, and `release()` right before
  a post-save `navigate()` in the same handler.
- A form chooses its record (§2); a system redirect that must never be held
  carries `bypassUnsavedChanges()`.
- A form must not register `saving` or `unconfirmed` unless it really has
  those states.

## 7. Evidence

Unit tests are in `web/tests/unsaved-changes-guard.test.tsx` (29 tests, run under
`createMemoryRouter`) and `web/tests/overlay-focus.test.ts`. They cover:

- Link, `navigate()`, POP and an unmarked REPLACE to another page are held;
  staying keeps the page, leaving proceeds;
- Escape means stay;
- a search change (PUSH and REPLACE) on a query-keyed form is held; the same
  change passes for a `samePathname` form;
- marked system redirects pass, both when the form unmounts (access loss) and
  while it is still mounted; browser back onto a marked redirect's entry
  (`/start` → `/list`, then the form) is held;
- two dirty forms: saving one keeps the other protected;
- saving and unconfirmed copy, and that the most severe state wins;
- a held navigation continues after `saved()`, and is cancelled when the form
  clears its state or unmounts without a save;
- `release()` lets a post-save redirect through;
- sign-out confirm and cancel; a held sign-out continues after `saved()` and is
  cancelled by a forced form close;
- two saving forms with a held navigation: it continues only when both save;
  one form closing unsaved cancels it in either order, and a form closed
  before the leave was held does not; the same for a held sign-out;
- a forced session end is never held;
- the guard over another open `ConfirmationAction`: focus, Escape and focus
  return; `focusMovedToUpperModal` yields only to a separate later modal;
- the `beforeunload` fallback without a provider.

Mutation checks (each made the named tests fail, then was reverted):

- Honouring the mark on POP fails the browser back test.
- Letting the last removal decide fails the three mixed multi-form tests.
- Not resetting at hold time fails "a form closed before the leave was held".

- Defaulting the record to the pathname fails both query-keyed form tests.
- Ignoring `bypassUnsavedChanges()` fails the mounted-form system redirect test.
- Continuing every held leave fails both "stays without a successful save" tests.
- Without the focus yield, the nested dialog test fails (focus stays on the
  dialog beneath).
- First head: removing the REPLACE exemption and bypassing the sign-out check
  each failed their tests.

`web/tests/antd-foundation.test.tsx` pins the new shell.

Real build, isolated PostgreSQL 17 with synthetic data
(`harness/guard-g1.mjs`, built on the VISIT-SUBMIT-001 harness;
[`evidence/results.json`](evidence/results.json)):

| ID | Result | Observation |
| --- | --- | --- |
| G1-STAFF 1440×900 | PASS | Link, forward (same-document POP) and sign-out each open the dialog; staying keeps the draft; leaving proceeds; 0 native prompts, 0 page errors. |
| G1-SAVING 1440×900 and 390×844 WebKit | PASS | Browser forward during a held PATCH shows "Kayıt devam ediyor". The dialog is the topmost element (RED before the stacking fix) and focus is on "Sayfada kal". When the save finished, the held navigation continued. |
| G1-UNCONFIRMED | PASS | An aborted PATCH, then a link, shows "Kaydın sonucu doğrulanamadı" with no "Kaydetmeden ayrıl". |
| G1-BACK-REDIRECT 1440×900 | PASS (RED before the fix) | `/` redirects to `/jobs` with the mark in its history entry; the staff member opens the visit, leaves a draft and presses browser back. The dialog opens and the page stays; "Kaydetmeden ayrıl" goes to `/jobs`. With the mark honoured on POP, the page left without a dialog. |
| G1-NESTED 1440×900 | PASS | With the "Yöneticiye öneri gönder" form drawer open, browser forward opens the guard above it. Focus starts on "Düzenlemeye devam et" and Tab cycles in the guard; Escape closes only the guard and focus returns to the same element in the drawer. |
| G1-NESTED-PALETTE 1440×900 | PASS (RED before the fix) | With the command palette open, browser forward opens the guard. Focus, Tab and Escape behave as above; the palette stays open and focus returns to its search field. Without the focus yield: focus stayed in the palette, Tab never reached the guard, Escape closed the palette and 20 page errors were logged. |
| G1-MENU 390×844 WebKit | PASS | A "Müşteriler" link in the mobile menu drawer opens the guard on top; focus is on the safe choice; staying keeps the page. |
| G1-MANAGER | PASS | Eight routes, back/forward and a nav link work; marked redirects (`/` → `/jobs`, `/calendar` → `/jobs`) pass; sign-out without drafts is immediate; no dialog. |
| G1-OPERATOR | PASS | The `/operator` login and its routes render; the customer login works; 0 page errors. |
| G1-OPERATOR-AUTH | PASS | A synthetic operator (granted with the operator CLI in the isolated database) signs in to `/operator/modules`; an unknown operator path redirects to modules; back, forward and reload work; "Çıkış yap" returns to the login form; no dialog, 0 page errors. |
| G1-MODES | PASS | All seven modes listed below. |

G1-MODES covered seven modes: 320×800, 390×844 WebKit, 768×1024 and 1440×900;
200% text (`html { font-size: 200% }`); a 320×256 reflow probe; and
reduced motion. In every mode:

- initial focus is on the safe choice;
- Tab cycles inside the dialog (WebKit uses Alt+Tab);
- Escape stays on the page;
- there is no horizontal scroll and the dialog fits;
- targets are at least 48 px (88 px at 200% text);
- the confirm button is reachable. At 320×256 the dialog scrolls internally.

Evidence limits:

- 200% text is a CSS simulation and the 320×256 viewport is a reflow probe; neither is real browser zoom.
- Real iOS Safari and other real devices were not run (NOT RUN). iOS may skip `beforeunload`; the in-app dialog does not depend on it.
- No form outside the visit pilot is registered yet, so the query-keyed record
  rule is covered by unit tests only; its first real-build check comes with the
  weekly report form in phase 4.
- On the visit page a staff member cannot open a `ConfirmationAction` while
  the meeting draft is dirty (submit stays disabled), so the real-build nested
  checks use the form drawer and the command palette; the confirmation dialog
  case is covered by the unit test.
