# UI-GUARD-001 — Platform-wide unsaved-changes guard

Status: **phases 1–3 and 6 merged in #711 (`a730569`, deployed 2026-12-16);
phases 4 and 5 merged in #714 and #715 and deployed with `9a1f3c3` on
2026-12-16; the phase 5 real-build follow-up (§7c) is on
`feat/ui-guard-001-phase5-realbuild`.** The owner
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

## 4a. Impeccable review (UI-008)

The vendored skill has no launcher (UI-008 scope), so its context step ran as
the documented "launcher unavailable" path: `PRODUCT.md`, the `DESIGN.md`
sections for decision forms, P-01, P-02, P-03 and confirmation dialogs, and
`DECISIONS.md` UI-001, UI-007, UI-009 and UI-010 were read directly. The mode
is **Operate**. References used, all under `.claude/skills/impeccable/`:

| Reference | Used for | Finding |
| --- | --- | --- |
| `SKILL.md` OPNEX scope | Refinement only, owned components, no new pattern | Met: the guard reuses `ConfirmationAction`; the only new CSS is the z-index layer rule. |
| `reference/craft-floor.md` | Read before the UI edits; States, Copy and the "a modal for a task that needs neither interruption nor protected focus" default | A modal is justified: leaving discards input, so the decision needs interruption and protected focus. States: dirty, saving and unconfirmed each have their own copy. |
| `reference/clarify.md` | Copy: name the action in the message and the button; one fact per state | Met: each title names the state, the description names the consequence, the destructive button names the action ("Kaydetmeden ayrıl", "Yine de ayrıl", sign-out variants). Copy accepted by the owner. Open note: "Düzenlemeye devam et" also labels the visit page's draft action, with the same meaning. |
| `reference/audit.md` | Technical audit, five dimensions | See below. |

Audit scores (review input, not acceptance; UI-001 and UI-003 still decide):

| Dimension | Score | Evidence |
| --- | --- | --- |
| Accessibility | 3/4 | `aria-modal` dialog, safe choice focused first, Tab contained, Escape stays, focus returned to the opener, the topmost dialog alone owns focus (G1-NESTED, G1-NESTED-PALETTE), targets ≥ 48 px (88 px at 200% text), reduced motion. Not run: screen readers and real iOS. |
| Performance | 4/4 | No new dependency; about 1 kB gzip for the shell and guard; one ref-based registry, no re-render per keystroke. Bundle budget in §7. |
| Theming | 4/4 | No new colour, spacing or type token; the dialog inherits `ConfirmationAction` styles. |
| Responsive design | 3/4 | Seven UI-003 modes, no horizontal scroll, internal scroll at 320×256. Real browser zoom and devices not run. |
| Implementation integrity | 4/4 | Owned component, existing overlay-focus helpers, no parallel layout or ARIA protocol. The bundled detector is not vendored, so it did not run. |
| **Total** | **18/20** | Excellent band, with the NOT RUN items above. |

## 5. Pilot: customer visit (phase 2)

`JobDetail.tsx` replaces the #710 local `beforeunload` effect with
`useUnsavedChanges(...)`. The label is "Görüşme sonucu" and the state maps as:

- `unconfirmed` while `meetingAttempt` is retained;
- `saving` while the draft is dirty and a save is pending;
- `dirty` while the draft is dirty.

The record is the job (`samePathname`). A confirmed meeting save calls
`saved()`, so a leave held during the save continues; an aborted or
superseded save does not. The VISIT-SUBMIT-001 A/B gate is unchanged.

## 5a. Phase 4 forms

UI-009 screen spec: no screen, region or layout changes. Each form only
reports its state to the existing guard, which shows the accepted P-02 dialog;
the leave paths are the P-03 ones in §3. Pattern IDs: P-02, P-03. Owned
components: `ConfirmationAction` (inside the guard), `ResponsiveFormDrawer`
(delivery attempt). No new pattern or exception.

All three screens are keyed by path parameters (`/jobs/:id` and
`/customers/:customerId/contacts/:contactId`), so each form passes
`sameRecord: samePathname`.

| Form | File | Label | States | `saved()` / `release()` |
| --- | --- | --- | --- | --- |
| Weekly report draft (staff, while the report is editable) | `web/src/jobs/WeeklyReportDetail.tsx` | Haftalık rapor taslağı | `dirty`: the existing structural comparison with the last saved draft (`isFormDirty`). `saving`: a draft save is in flight. No `unconfirmed`: the draft PATCH keeps no replay, and a failed save leaves the form dirty. | `saved()` after a stored draft. |
| Delivery attempt drawer (manager) | `web/src/jobs/SaleDeliveryAttemptDrawer.tsx` | Teslimat denemesi | `dirty`: a reason, the confirmation or a delivery field differs from what the drawer opened with. `saving`: the POST is in flight. `unconfirmed`: an ambiguous answer froze the exact retry (same `clientActionId`), which exists only in this drawer. | `saved()` after the 201, before the drawer closes. |
| Contact edit (manager, admin) | `web/src/ContactManagement.tsx` | İlgili kişi bilgileri | `dirty`: the uncontrolled inputs differ from the loaded record (the same `compareFields` the save uses), or a compared or merged draft is open. `saving`: a field save is in flight. No `unconfirmed`: a lost answer is resolved by comparing with the current record, not by a retained replay. | `saved()` after a stored save. `release()` before the redirect that follows a permanent delete. |

Closing the delivery drawer itself (its close button or "Vazgeç") is not a
page leave and is not held; the guard covers leaving the page. The contact
form's "Vazgeç" navigates to the customer, so it is held like any other leave.

## 5b. Phase 5 forms

UI-009 screen spec: no screen, region or layout changes. As in phase 4, each
form only reports its state to the existing guard (P-02 dialog, P-03 leave
paths in §3). Pattern IDs: P-02, P-03. Owned components: `ConfirmationAction`
(inside the guard), `ResponsiveFormDrawer` (calendar plan, staff offboarding,
change request). No new pattern or exception.

**Dirty tracking.** Most of these forms had none. Phase 5 adds one shared
helper, `web/src/navigation/form-changes.ts`:

- `useFormChanges(values?)` serializes the form's controls from the DOM, plus
  any `values` the form keeps only in React state (searchable selects,
  picked product rows), so controlled and uncontrolled inputs are handled
  alike. Wheel date/time fields need no `values`: they keep a native proxy
  input with the value (`wheel-field-proxy`).
- Until the user first interacts with the form (`input`, `change`,
  `pointerdown` or `keydown` inside it), the baseline follows every render.
  Values the page fills in itself (loaded records, async defaults) are
  therefore never reported as edits. After that, the form is dirty while it
  differs from the baseline; typing the original value back makes it clean.
- The listener only marks the interaction; it never updates React state
  itself. A state update there runs before React handles the same event and
  resets the controlled field, losing the keystroke (found by the real-build
  sweep, §7b). Controlled changes are measured by the render they cause, and
  uncontrolled ones in the next task.
- `reset()` takes the current values as the new baseline (after an in-place
  save). A new form element starts clean; a form that leaves the page is
  never dirty.
- `useGuardedForm(pending, label, { sameRecord, values })` combines it with
  `useUnsavedChanges` for forms that have only `dirty` and `saving`.

Forms whose draft is already explicit state (notes, the change request, the
assignment transfer, the backup schedule, the two job time fields) compare
that state directly instead.

**Record.** Create screens keep the default record (path and query), so the
weekly report request (`?periodStart`, `?staffUserId`) and the follow-up
(`?source`) treat another query as another record. The backup schedule also
keeps the default record: its `?section=` query decides which section is
mounted, so another section is a leave (corrected in §7c). Every form inside a
record page (`/customers/:id`, `/jobs/:id`, `/products/:id`, `/users/:id`,
`/staff/:id`) and the calendar plan, whose drawer stays open while `?event=`
changes, use `samePathname`.

| Form | File | Label | States | `saved()` / `release()` |
| --- | --- | --- | --- | --- |
| New general task | `GeneralTaskCreate.tsx` | Yeni genel görev | dirty, saving, unconfirmed (retained attempt) | `release()` before `onCreated` |
| New meeting / visit | `SalesMeetingCreate.tsx` | Görüşme / ziyaret planla | dirty, saving (also during the past-start acknowledgement), unconfirmed | `release()` before `onCreated` |
| New product delivery | `DeliveryCreate.tsx` | Yeni ürün teslimi | dirty, saving (also acknowledgement), unconfirmed | `release()` before `onCreated` |
| Follow-up | `jobs/FollowUpCreatePage.tsx` | Takip işi | dirty, saving (also acknowledgement), unconfirmed | `release()` before `onCreated` |
| Weekly report request | `WeeklyReportCreate.tsx` | Haftalık rapor isteği | dirty, saving, unconfirmed | `release()` before `onCreated`; `saved()` before the bulk result view |
| Sale (from a visit and standalone) | `SaleCreate.tsx` | Satış kaydı | dirty, saving, unconfirmed | `release()` before `onCreated` |
| New product | `ProductForm.tsx` (`ProductCreateScreen`) | Yeni ürün | dirty, saving | `release()` before `onCreated` |
| Product edit | `ProductDetail.tsx` | Ürün bilgileri | dirty, saving | `saved()` after a stored update |
| New customer (and its first contact) | `CustomerList.tsx` (`CustomerCreateFlow`) | Yeni müşteri | dirty, saving | `release()` before the redirect; `saved()` and a new baseline when the customer was stored but the contact failed |
| Customer general information | `CustomerDetail.tsx` (`CustomerEditForm`) | Müşteri bilgileri | dirty, saving | closes on save (see below) |
| Customer contact details (staff) | `CustomerEnrichmentForm.tsx` | Müşteri iletişim bilgileri | dirty, saving | closes on save |
| New contact | `ContactManagement.tsx` (`ContactCreateForm`) | Yeni ilgili kişi | dirty, saving | closes on save |
| New user | `UserManagement.tsx` (`UserCreateForm`) | Yeni kullanıcı | dirty, saving | `release()` before `onCreated` |
| User name and role | `UserManagement.tsx` (`UserDetailView`) | Kullanıcı bilgileri | dirty | new baseline after a stored change; `release()` before the post-delete redirect |
| Staff profile | `StaffProfiles.tsx` | Personel profili | dirty, saving | `saved()` and a new baseline |
| Confidential staff note | `StaffConfidentialNotes.tsx` | Gizli yönetim notu | dirty (non-empty text), saving, unconfirmed | `saved()` after a stored note |
| Job note | `jobs/JobNotes.tsx` | İş notu | dirty (note or invoice number), saving, unconfirmed | `saved()` after a stored note |
| General task edit | `jobs/GeneralTaskEditForm.tsx` | Görev bilgileri | dirty, saving | closes on save |
| Meeting edit | `jobs/SalesMeetingEditForm.tsx` | Görüşme bilgileri | dirty, saving | closes on save |
| Delivery assignee | `jobs/DeliveryAssigneeEditForm.tsx` | Teslim sorumlusu | dirty, saving | closes on save |
| Planned time | `JobDetail.tsx` (`JobScheduleEditForm`) | Planlanan zaman | dirty (time or reason), saving | closes on save |
| Actual delivery time | `JobDetail.tsx` (`DeliveryItemActualTimeForm`) | Gerçekleşen teslim zamanı | dirty, saving | value becomes the saved one |
| Assignment and time transfer | `jobs/AssignmentTransferForm.tsx` | Atama ve zaman değişikliği | dirty (across its transfer, reason and acknowledgement panels), saving | `saved()` before the panel closes |
| Staff change request | `jobs/ChangeRequests.tsx` (`StaffChangeRequestAction`) | Yöneticiye öneri | dirty, saving, unconfirmed (retained attempt awaiting recheck) | `saved()` after a stored request |
| Calendar plan | `calendar/CalendarPage.tsx` (`EventForm`) | Takvim planı | dirty, saving, unconfirmed (retained attempt) | `saved()` before the drawer closes |
| Staff offboarding plan | `people/StaffOffboardingWorkflow.tsx` | Personel ayrılma planı | dirty, saving (submitting and reconciling). No `unconfirmed`: an unknown outcome is persisted and recovered on return. | `saved()` on success |
| Backup schedule | `settings/BackupRecoveryPage.tsx` | Zamanlanmış yedekleme politikası | dirty (differs from the stored policy), saving | `saved()` after a stored policy |

**In-page forms that close on save.** A form that unmounts or resets itself
after a successful save (marked "closes on save") cannot call `saved()` from
inside: it leaves the registry. Under the §3 rule a leave held while it was
saving is therefore cancelled, not continued; the user stays on the saved
record and can leave again. Forms whose save handler they own call `saved()`
and continue the leave.

**Delete while editing.** The customer page keeps the permanent delete
reachable while the general information form is open. Its redirect after a
confirmed delete carries `bypassUnsavedChanges()`: the record is gone, so its
draft has nothing left to protect. (Product edit replaces the page, so delete
is not reachable while editing.)

**Not guarded, on purpose:**
- Sign-in, operator sign-in, password change and the admin password reset:
  credentials are never kept as a draft.
- Search and filter forms (customer list, product list, job filters,
  intervention history): they hold a view, not a record.
- Command and reason dialogs (`ReasonDialog`, job invalidation, weekly report
  removal, the manager's change request decision): a short confirmation of one
  command, closed by its own cancel button.

## 6. Rollout

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Data-router shell and shared guard | Merged, #711 |
| 2 | Customer visit pilot, #710 protection moved to the shared guard | Merged, #711 |
| 3 | Staff, manager and operator regression, seven UI-003 modes | Merged, #711 |
| 4 | Weekly report, delivery attempt and contact forms (§5a). The weekly report and contact forms already tracked dirty state; the delivery drawer now derives it from its opening values. | Merged, #714 |
| 5 | Other create/edit forms (§5b), with the shared `useFormChanges` tracking | Implemented on `feat/ui-guard-001-phase5-forms` |
| 6 | Catalog rule: new forms report state through `useUnsavedChanges` | Merged, #711: DESIGN.md P-02 and P-03, `DECISIONS.md` UI-009 amendment of 2026-12-15. AGENTS.md is unchanged; it already sends UI work to the catalog and must not repeat its rules. |

Guidance for phases 4 and 5:

- A form calls `saved()` when its save succeeds, and `release()` right before
  a post-save `navigate()` in the same handler.
- A form chooses its record (§2); a system redirect that must never be held
  carries `bypassUnsavedChanges()`.
- A form must not register `saving` or `unconfirmed` unless it really has
  those states.
- A form without its own dirty state uses `useFormChanges` /
  `useGuardedForm` (§5b) and passes any value it keeps only in React state as
  `values`.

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

UI-009 standard regression. The guard changes six shared focus
containments and mounts the app under a new router shell, so the earlier
accepted runners were run again on this branch (`2ee8089`, then the edge-case
fixes and this documentation; no web code changed after that run). Each runner
builds or previews the production bundle, so it also exercises the new shell.
All runners use synthetic data and their own assertions; a non-zero exit fails.

| Standard | Runner | Result |
| --- | --- | --- |
| P-02 overlay focus (measured pilots) | `web/scripts/pm-past-meeting-acceptance.mjs` (candidate) | PASS, 123 captures |
| P-02 overlay focus, Chromium + WebKit | `docs/evidence/ui-009-s3b-audit/p01-d3-g/pm-delta/capture-pm-delta.mjs` | PASS, 56/56 cases, 0 below floor, 0 overflow |
| P-02.3 form validation in AppShell | `web/scripts/ui-009-p02-3-acceptance.mjs` | PASS, 14/14 runs |
| P-02.4 conflict, unknown outcome, receipt | `web/scripts/ui-009-p02-4-acceptance.mjs` | PASS, 21/21 runs |
| P-03 header, return and context | `web/scripts/ui-009-p03-acceptance.mjs` | PASS, 35/35 runs |
| P-03 Intervention Center (RESCUE-006/B) | `web/scripts/rescue-006b-operations-acceptance.mjs` | PASS, 19 captures |
| P-08 feedback, confirmation, notification panel | `web/scripts/ui-009-p08-acceptance.mjs` | PASS, 39/39 flows, 156 targets |
| C2 patterns | `npm run smoke:c2` | PASS, 116 checks on 40 surfaces |
| Responsive smokes, including P-14 job detail priority | `npm run smoke:responsive` (13 scripts) | PASS |
| Bundle budget | `npm run bundle:check` | PASS, 109 chunks ≤ 500,000 bytes |

The unit suites that own these contracts (`overlay-focus`,
`responsive-form-drawer-focus`, `confirmation-action`, `reason-dialog`,
`notification-center`, `context-return`, `route-navigation`, `page-header`)
run in the full web suite.

Evidence limits:

- 200% text is a CSS simulation and the 320×256 viewport is a reflow probe; neither is real browser zoom.
- Real iOS Safari and other real devices were not run (NOT RUN). iOS may skip `beforeunload`; the in-app dialog does not depend on it.
- The phase 4 forms are all keyed by path parameters (§5a). The query-keyed
  record rule got its real-build check in phase 5 (G5-WEEKLY-QUERY, §7b).
- On the visit page a staff member cannot open a `ConfirmationAction` while
  the meeting draft is dirty (submit stays disabled), so the real-build nested
  checks use the form drawer and the command palette; the confirmation dialog
  case is covered by the unit test.

## 7a. Phase 4 evidence

Unit tests run each real form inside the production router shape
(`web/tests/unsaved-guard-router.tsx`: one splat data route wrapped by
`UnsavedChangesProvider`, as in `main.tsx`):

- `web/tests/sale-003-1c-delivery-attempt-drawer.test.tsx`:
  - an untouched drawer leaves, and an edited one is held;
  - staying keeps the input, and clearing it again releases the hold;
  - a leave held during the POST continues after the 201;
  - an ambiguous answer shows the unconfirmed copy and keeps "Tekrar dene".
- `web/tests/weekly-report-detail.test.tsx`:
  - a dirty draft is held, and a saved draft leaves;
  - a leave held during the save continues once the draft is stored;
  - a rejected save keeps the dialog with the dirty copy and the text.
- `web/tests/contact-comparison.test.tsx`:
  - a typed change holds a leave and "Vazgeç";
  - typing the saved value back releases the hold;
  - a held save continues after the server confirms;
  - a conflicting save keeps protecting the draft;
  - the redirect after a permanent delete passes.

Mutation checks. Each made the named tests fail and was then reverted:

| Mutation | Failing tests |
| --- | --- |
| Drawer without `saved()` | 1 test |
| Drawer never dirty | 1 test |
| Drawer without `unconfirmed` | 1 test |
| Weekly report without `saved()` | 1 test |
| Weekly report without `saving` | 2 tests |
| Contact without `saved()` | 1 test |
| Contact without `release()` | 1 test |
| Contact ignoring typed edits | 3 tests |

Full web suite: 316 files, 4,417 tests passed.

Real build ([`evidence/results-phase4.json`](evidence/results-phase4.json)):

- **Weekly report and contact:** `harness/guard-g4.mjs` on the VISIT-SUBMIT-001
  isolated PostgreSQL 17 harness, with synthetic data.
- **Delivery attempt:** `harness/guard-g4-delivery.mjs`, the real web entry
  under Vite with the SALE-003.1C mocked API boundary. `build-g4-delivery.sh`
  assembles it from that capture script.

| ID | Result | Observation |
| --- | --- | --- |
| G4-WEEKLY 1440×900 | PASS | With an unsaved draft, the list link, browser forward (POP) and sign-out each open the dialog (sign-out with "Kaydetmeden oturumu kapat"). Staying keeps the text. After "Taslağı kaydet" the link leaves without a dialog. 0 native prompts, 0 page errors. |
| G4-WEEKLY-SAVING-390 WebKit | PASS | Browser forward during a held draft PATCH shows "Kayıt devam ediyor". The dialog is the top element above the sticky action bar and bottom navigation. When the save finished, the leave continued. |
| G4-CONTACT 1440×900 | PASS | A changed title holds "Vazgeç", and staying keeps it. Typing the saved value back lets "Vazgeç" leave. After "Bilgileri kaydet", "Vazgeç" leaves without a dialog. |
| G4-CONTACT-390 WebKit | PASS | Browser forward with a changed title opens the dialog on top; "Kaydetmeden ayrıl" goes to the customer. |
| G4-DELIVERY-DIRTY 1440×900 and 390×844 WebKit | PASS | With the drawer open: untouched, browser forward leaves. With a note, the dialog opens above the drawer. Staying keeps the drawer and the note; "Kaydetmeden ayrıl" leaves. No POST. |
| G4-DELIVERY-SAVING 1440×900 | PASS | Browser forward during a held POST shows "Kayıt devam ediyor"; after the 201 the leave continued. |
| G4-DELIVERY-UNCONFIRMED 1440×900 | PASS | After an aborted POST, browser forward shows "Kaydın sonucu doğrulanamadı". "Sayfada kal" keeps the drawer with "Tekrar dene". |

The phase 1–3 real-build cases (`guard-g1.mjs`, including G1-OPERATOR-AUTH
with a synthetic operator) were run again on this branch: 12/12 PASS. The
results are in the same file.

Screenshots:
- [weekly report 1440](evidence/phase4-weekly-1440.png);
- [weekly report saving 390](evidence/phase4-weekly-saving-390.png);
- [contact 390](evidence/phase4-contact-390.png);
- [delivery 1440](evidence/phase4-delivery-1440.png);
- [delivery 390](evidence/phase4-delivery-390.png);
- [delivery unconfirmed 1440](evidence/phase4-delivery-unconfirmed-1440.png).

Evidence limits:
- The delivery cases use the SALE-003.1C mocked API boundary, not a server.
  Requests issued while a browser context was closing reached the unused Vite
  proxy and failed; no case reads them.
- The phase 1 limits in §7 still apply: no real devices, no screen readers,
  and no real browser zoom.

## 7b. Phase 5 evidence

Unit tests run the real forms inside the production router shape
(`web/tests/unsaved-guard-router.tsx`):

- `web/tests/form-changes.test.tsx` (the helper):
  - values the page fills in before the first edit are ignored;
  - a typed change is dirty, and typing the original back is clean;
  - checkboxes and rows added after an edit are tracked;
  - `reset()` and a new form element start clean;
  - a value held only in component state counts after an interaction.
- `web/tests/general-task-create.test.tsx`:
  - an untouched form leaves; a typed title is held;
  - a quick schedule chip (state only) is held;
  - the post-create navigation passes;
  - an unknown-outcome create shows the unconfirmed copy.
- `web/tests/weekly-report-create.test.tsx`:
  - an untouched form leaves after the page filled its defaults;
  - another `?periodStart` is another record and is held;
  - the post-create navigation passes.
- `web/tests/job-notes.test.tsx`:
  - an empty note leaves, a typed one is held;
  - a leave held during the send continues once the note is stored;
  - a retained unknown-outcome send shows the unconfirmed copy.
- `web/tests/ui-guard-phase5-inpage-forms.test.tsx` (customer contact details):
  - the phone field still gets focus through the merged ref;
  - a query change on the same record passes, another page is held;
  - an untouched form leaves.
- `web/tests/crm-detail-screen.test.tsx`: a permanent delete during an unsaved
  customer edit redirects without holding.

A test that types into an uncontrolled field waits one task before leaving,
because those fields are measured in the next task. Without the wait the
result depends on timing: it passed locally and failed in the first hosted
CI run. With the measurement slowed to 50 ms, both affected tests failed every
time; with the wait, they passed 5 runs out of 5.

Mutation checks. Each made the named tests fail and was then reverted:

| Mutation | Failing tests |
| --- | --- |
| Helper ignores pointer and key interactions | 2 tests |
| Helper ignores `values` | 1 test |
| Helper baseline frozen at mount (page-filled values count as edits) | 2 tests |
| General task without `release()` | 1 test |
| General task without `unconfirmed` | 1 test |
| Weekly report request keyed by pathname | 1 test |
| Job note without `saved()` | 1 test |
| Job note without `unconfirmed` | 1 test |
| Customer delete without `bypassUnsavedChanges()` | 1 test |
| Contact details keyed by path and query | 1 test |
| Contact details ref not merged (focus lost) | 1 test |
| Contact details not tracked | 1 test |

Full web suite: 318 files, 4,436 tests passed.

Real build ([`evidence/results-phase5.json`](evidence/results-phase5.json)):
`harness/guard-g5.mjs` on the VISIT-SUBMIT-001 isolated PostgreSQL 17 harness,
with synthetic data.

| ID | Result | Observation |
| --- | --- | --- |
| G5-TASK 1440×900 | PASS | Staff new general task: untouched, the list link leaves. Typed text stays in the clean title field. A quick schedule chip alone, and a typed title, each open the dialog. After "Görevi oluştur" the redirect to the new job is not held. 0 native prompts, 0 page errors. |
| G5-WEEKLY-QUERY 1440×900 | PASS | Manager weekly report request at `?periodStart=…`. "Yeni iş → Haftalık Rapor" goes to the same path without the query. Untouched, it leaves; with a typed note the dialog opens, because the query is the record. Staying keeps the query and the note; "Kaydetmeden ayrıl" goes to the page without the query. |
| G5-CUSTOMER-EDIT-390 WebKit | PASS | Manager customer general information: browser forward (POP) with a changed name opens the dialog on top. Staying keeps the form; "Kaydetmeden ayrıl" leaves. |
| G5-NOTE-SAVING 1440×900 | PASS | Staff job note: with a typed note, forward is held ("Kaydedilmemiş değişiklikler var"). During a held POST it shows "Kayıt devam ediyor", and once the note is stored the leave continues. |
| G5-TYPING 1440×900 | PASS | Keyboard typing into a clean field keeps the text on 9 screens: new task, meeting, delivery, weekly report request, standalone sale, job note, new product, new customer and new user. |

**Defect found and fixed in this sweep.** In the first real-build run, typing
into the weekly report request's note lost every keystroke; the unit tests
had passed. Cause: the tracker's native listener updated React state before
React handled the same event, so React re-rendered with the old value and
reset the controlled field. The listener now only marks the interaction (§5b).
A real-build mutation confirmed the regression check: with the old listener
G5-TYPING failed on the task title, meeting title, weekly report note and sale
description; with the fix it passed on all 9 screens. A jsdom reproduction
was tried and did not reproduce the browser behaviour, so G5-TYPING is the
regression check for this defect.

The phase 4 (`guard-g4.mjs`, 4/4) and phases 1–3 (`guard-g1.mjs`, 12/12,
including G1-OPERATOR-AUTH with a synthetic operator) real-build cases were
run again on this branch and passed. The results are in the same file.

Screenshots:
- [new task 1440](evidence/phase5-task-1440.png);
- [weekly report request, query-keyed 1440](evidence/phase5-weekly-query-1440.png);
- [customer edit 390](evidence/phase5-customer-edit-390.png);
- [job note saving 1440](evidence/phase5-note-saving-1440.png).

Evidence limits:
- Not every phase 5 form had its own real-build case in #715: calendar, the
  visit-based sale, the follow-up and the backup schedule needed harness
  preconditions. Their real-build check followed in §7c.
- The offboarding, assignment transfer, change request, staff profile and
  confidential note forms have no dedicated guard test; their wiring follows
  the tested patterns.
- The first interaction ends the page-fill phase. A default that arrives
  after the user has already clicked into the form counts as a change, and
  shows the dialog on an otherwise untouched form.
- The phase 1 limits in §7 still apply: no real devices, no screen readers,
  and no real browser zoom.

## 7c. Phase 5 real-build follow-up

After #715 was deployed, the four forms without a real-build case got one.
For calendar and backup, the isolated harness turns the feature flags on with
`VS_MODULES_ON=1` (`CALENDAR_ENABLED`, `BACKUP_ENABLED`; no backup engine,
encryption or remote storage). The visit-based sale starts a visit; the
follow-up uses a general task completed through the API (start, submit,
manager approval). Follow-up creation is a management action, so the manager
runs it.

**Defect found and fixed.** The backup schedule form was keyed with
`samePathname` in #715. Switching from "Zamanlama" to another section only
changes `?section=`, so it was never held. The schedule form unmounted and
the changed policy was lost without a dialog. It now keeps the default record
(path and query), and `web/tests/backup-recovery-page.test.tsx` covers it
(with the old wiring: 1 failed). A real-build mutation confirmed it:
G5-BACKUP failed with the old wiring and passed with the fix.

A suspected second gap was disproved. A calendar time change made only
through the wheel is caught without passing state as `values`, because the
wheel field keeps a native proxy input. G5-CALENDAR-TIME-390 passed both with
and without `values`, so that change was reverted and the case kept as
coverage.

Real build ([`evidence/results-phase5-realbuild.json`](evidence/results-phase5-realbuild.json)):

| ID | Result | Observation |
| --- | --- | --- |
| G5-CALENDAR 1440×900 | PASS | Manager "Yeni plan" drawer. The drawer is modal, so the leave is browser forward (POP). Untouched, it leaves. A typed title is held; staying keeps it; "Kaydetmeden ayrıl" leaves. After an aborted POST, forward shows "Kaydın sonucu doğrulanamadı", and "Sayfada kal" keeps the drawer with "Özgün isteği tekrar dene". |
| G5-CALENDAR-TIME-390 WebKit | PASS | Only the start time changes through the wheel; forward opens the dialog on top. |
| G5-CALENDAR-QUERY 1440×900 | PASS | With `?event=` selected and a draft in the open drawer, browser back removes the query: no dialog, and the drawer and draft stay (same record). |
| G5-BACKUP 1440×900 (admin) | PASS | "Zamanlama" → "Genel bakış" tab: untouched passes. A changed daily retention is held; staying keeps it; "Kaydetmeden ayrıl" switches. After "Zamanlamayı kaydet" the switch passes. |
| G5-VISIT-SALE 1440×900 | PASS | Staff sale from a started visit: untouched leaves; a typed title is held, kept and leaves on "Kaydetmeden ayrıl". |
| G5-FOLLOW-UP 1440×900 | PASS | Manager follow-up at `?source=…` of a completed task: the page's own suggestions do not count; typed instructions are held, kept and leave on "Kaydetmeden ayrıl". |

The #715 cases were run again in the same build: G5 5/5, G4 4/4 and G1 12/12,
including G1-OPERATOR-AUTH with a synthetic operator. All 24 real-build cases
passed.

Screenshots:
- [calendar unconfirmed 1440](evidence/phase5-calendar-unconfirmed-1440.png);
- [calendar wheel time 390](evidence/phase5-calendar-time-390.png).

Evidence limits:
- G5-BACKUP and G5-CALENDAR have no dialog screenshot. The harness took them
  after "Kaydetmeden ayrıl"; their dialogs are recorded in the results file.
- The offboarding, assignment transfer, change request, staff profile and
  confidential note forms still have no dedicated real-build case.
- The phase 1 limits in §7 still apply: no real devices, no screen readers,
  and no real browser zoom.
