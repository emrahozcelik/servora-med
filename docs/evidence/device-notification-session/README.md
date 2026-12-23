# Device notifications across sessions

Baseline main 8364f13952043903eebc270a7340881b5b30709c.
Pre-ENG candidate tree before evidence 859a1b368c4f944cf392457ed3dfa3b518598455.
All identities, permissions, registrations and HTTP responses in the browser
checks were synthetic. Screenshots use Chromium and fictional data.

## AppShell

A temporary Playwright driver reused the openCase and matrixSamples setup in
web/scripts/connected-workflows-recovery-acceptance.mjs. It used the Vite
entry with production CSS, Turkish locale, Istanbul time, fixed browser clock,
event stream disabled, mocked API, Notification and PushManager, and a stub
service worker registration. Open /settings/notifications, then the bell and
Kurulum ve cihaz bildirimleri. A delayed status read, HTTP 500 and renewal
with no active subscription previously showed Kapalı in Settings. The two
surfaces now agree on loading, retry and renewal.

[Before HTTP 500](before-settings-error.png) · [After HTTP 500](settings-phone-error.png) ·
[Renewal](center-phone-renew.png) · [Blocked permission](center-phone-denied.png) ·
[Verified at 200% text](settings-text-200-active.png)

For each surface check one expected accessible action by role and Turkish name.
Use granted permission with no subscription, matching active subscription,
renewal required, or HTTP 500. Also check denied permission with an existing
server record. The renewal fixture in this matrix has no server record.

| Browser | Sizes and modes | Surface checks |
| --- | --- | --- |
| Chromium | 10 | 100 passed |
| WebKit | 10 | 100 passed |

Sizes in CSS pixels were 320×800, 390×844, 768×1024, 1440×900, 1023×820,
1024×820 and 320×225. Extra modes were 390×844 at 200% root font, 390×844
reduced motion, and 320×225 at DPR 4 as a reflow equivalent. After focus
and scrolling, document and button horizontal overflow were zero, button
centers were unobstructed, and targets were fully within the viewport.
No unexpected requests, writes or page errors were observed.

Separate 390×844 keyboard checks used Tab in Chromium and Option+Tab in
WebKit to reach Tekrar dene. On both surfaces Enter triggered one status
read and focused the available action after a verified empty result. A
component test also checks that navigating away prevents focus restoration.

## Revocation and background refresh

With the same synthetic setup, return a current-session subscription and
vary [permission set to Ask](settings-390-default.png), [required key renewal](settings-390-renew.png)
and [a failed local subscription read](center-390-read-error.png).
Each case offers a separate action to revoke the verified record.

In both surfaces, focus that action, dispatch an online event and hold the
status response. Check that focus stays inside the section. Move focus to
another link or the back button and release the response. Focus must stay
there. Repeat without moving focus and confirm the same action regains it.
Press Enter and verify one DELETE, a fresh empty status, and no enrollment.
All 24 cases passed across Chromium and WebKit at 320 and 390 CSS pixels.
The Strict Mode regression suite also checks account changes after a server
read failure and protects a different local subscription during cleanup.

## Concurrent revocation and rotation

The PostgreSQL 17 tests in web-push-dispatch-postgres.test.ts exercise both
commit orders, stale fingerprints, simultaneous competing rotations, recovery
after revocation, a different session, explicit re-enrollment and a claimed
delivery. The previous endpoint is retained as disabled. Silent rotation
keeps the opt-in ID, so a waiting DELETE still targets that ID only.

A temporary Playwright driver used the same AppShell fixture at 390 CSS pixels.
For each surface, reject a guarded POST with 409, verify one additional status
read on retry with no repeated POST, then revoke. In the second scenario, hold
the POST from one browser context until another context has revoked the shared
mock session. Return a conflict followed by empty status. Check that the action
returns to explicit enable. All eight Chromium and WebKit cases passed.
The two contexts shared synthetic API state, not a native PushManager. The
browser checks and PostgreSQL tests ran separately.

## Delayed missing-browser cleanup

Two controllers share simulated status in web-push-controller.test.ts.
One holds a missing-browser request while the other rotates the subscription.
The first sends the original ID and fingerprint and then reads the new record.

Separate PostgreSQL 17 tests preserve a pending delivery after stale cleanup
for both an endpoint change and a keys-only change. Explicit DELETE with the
same ID still abandons the delivery. Both orders of matching cleanup and
explicit DELETE leave USER_DISABLED in storage and prevent rebind on the
same session and on a fresh login. Before the fix both stale cleanup tests
abandoned the new delivery and cleanup-first remained recoverable.

The route test verifies that the old ID-only request returns 404 without
calling storage. Full compatibility with already-open browser tabs remains
a separate pre-release check.

## Session and delivery boundaries

- The App logout/login regression observes one initial status read, no
  recovery while logged out, then one fresh read, one owned rebind and a
  confirming read. No automatic permission prompt or browser subscription.
  Controller tests cover concurrent startup signals, a negative rebind,
  a mismatched final read, errors and stale responses after identity changes.
- Signals during an operation join it. A later browser change may need the
  next focus, online, visibility or subscription signal to be observed.
- On isolated PostgreSQL 17 two devices queue one assignment each. After
  revocation a previously claimed send fails the lifecycle guard. New
  assignments and reminders still create in-app records with zero deliveries.
  After rebind both old deliveries remain abandoned. Two new event kinds
  yield four eligible deliveries, with duplicate enqueue suppressed. This
  test records success under the guard. Separate dispatcher tests use a fake
  provider. User read state is independent of provider delivery.
- Standard platform suite 40 passed. A temporary composition of main, this
  patch and ENG #813 at 9401db832e9dfa47e94d2a62c7116bd4979b1aba passed
  42 platform tests, 260 focused server tests and 215 focused web tests.
  This composition matches the final base 6b68c79 plus the device changes.
  No pending ENG migration entered the standard catalog. The two shared
  Settings file changes in #599 at 8b8bf6c applied cleanly in a dry run.

Physical iOS Home Screen and Android devices, live push delivery, native
browser zoom and assistive technology were not tested.
