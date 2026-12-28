# JOB-019 · Approval with customer confirmation

[Contact editor keyboard acceptance](access-races/README.md#contact-editor-keyboard-acceptance)
covers the follow-up on `debf598` and the latest browser run.

[Delayed responses and the bundle budget](access-races/README.md) cover the
follow-up on `1c74e6d`.

[Contact access and reselection](contact-access/README.md) covers the review of
`c319d1b` and the contact checks.

[Follow-up acceptance for the linked sale and confirmation history](sale-retry/README.md)
covers the external review of `b9d3ee6`. The original run is preserved below.

## Initial acceptance

The tested application commit is `9e4644a4d19954f00c5a3dfbd43fe334135edffb` on
`f58de75` (including #841 and #842). The evidence commit adds only this directory.
Captured 26 December 2026 with Playwright 1.55.1, headless Chromium and WebKit on macOS.
See [measurements](checks.json) and [SHA-256 manifest](SHA256SUMS).

## Screen contract and observations

Job detail retains the protected P-14 lifecycle strip and the PM/V3 entry.
The approval action opens the existing JobWorkflowDialog and ReasonDialog (P-02).
The order is identity, consequence, missing prerequisite, staff evidence, eligible
callback, linked records and editable follow-up, optional note, then review and
one explicit decision (P-01). P-12 uses PhoneInput and WheelDateTimeField.
The CRM editor has a separate save action and no nested dialog. The already
submitted job stays pending after contact creation. No customer statement,
call time or source is inferred. A successful refresh selects only the returned
eligible contact. Approval history uses the saved evidence.

| Review point | Result |
| --- | --- |
| [Missing contact on a small phone](chromium-visit-320.png) | The cause and action are visible on open. A failed read offers retry instead. |
| [Contact editor](webkit-visit-add.png) | The name and phone are required. The editor explains persistence after cancellation. |
| [Receipt](webkit-visit-receipt.png) | The source gets focus after saving. An existing eligible standard delivery contact needs no new source. |
| [Incomplete decision](webkit-visit-shortcut.png) | The shortcut focuses the missing control without submitting. |
| [Ready to approve](chromium-visit-ready.png) | The summary repeats the customer, contact, times and source near the decision. |

## Reproduction and coverage

Use the repository test database provisioning procedure with an isolated
PostgreSQL 17 database named `servora_med_test_outcome_*` on 127.0.0.1.
Build the server and web app first. Use a private absolute output directory
outside the checkout for `ARTIFACTS`. Run from the repository root.

```sh
(cd server && npm run build)
(cd web && npm run build)
(cd web && npm test -- --run)
(cd server && JOB019_BROWSER=1 OUTCOME_BROWSER_DIR="$ARTIFACTS/job019" npm test -- --run tests/outcome-review-postgres.test.ts -t 'real outcome HTTP sessions')
(cd server && OUTCOME_BROWSER_DIR="$ARTIFACTS/v3" npm test -- --run tests/outcome-review-postgres.test.ts -t 'real outcome HTTP sessions')
(cd web && PM_PROFILE=candidate PM_EVIDENCE_DIR="$ARTIFACTS/pm" node scripts/pm-past-meeting-acceptance.mjs)
```

- Both builds and 4,759 web tests passed. The existing Chromium PM candidate
  produced 123 captures with zero recorded errors or target violations. Its mock
  API clock was 2026-12-01T13:00:00Z. The real V3 HTTP replay passed T1, T2,
  E1, S1 and G1–G6 without a legacy bundle. The extra runs are local-only.
- [Browser runner](../../../web/scripts/callback-approval-browser.mjs) and
  [HTTP fixtures](../../../server/tests/outcome-review-postgres.test.ts) used
  synthetic sessions with a local API, real React AppShell, CRM and PostgreSQL.
  The manager approved a pending historical visit, the admin approved a delivery
  and a normal started visit had no callback controls. Both engines completed
  all three paths. One edited follow-up, saved source and no fabricated START
  were checked in the database.
- Fault injection covered a 503 on read, an expired hold in the GET response,
  stripping the source from an approval to simulate an old client (real 409),
  and losing the response after a real delivery approval. A replay required a
  user action and used the identical body. The old payload test does not certify
  a specific old browser bundle. Unit tests cover ambiguous CRM writes, repeated
  clicks, duplicate response, changed proof/contact, and expired release.
- Turkish locale, Europe/Istanbul, runner clock, fixtures relative to that
  clock and reduced motion. Widths 320, 390, 768, 1024 and 1440 include
  320×800, 390×844, 768×1024 and 1440×900. Also tested 390×430, long
  instructions and 200% root text. Both engines showed zero horizontal overflow
  and zero targets below 44×44 across 248 measured target instances in 30
  samples. The checkbox target is its label. Closed details content and hidden
  wheel proxies are excluded. The 320 CSS px reflow probe and the PM/V3
  320×225 viewport simulate narrow layouts.
- Independent code and visual reviews led to fixes for the first consequence
  preview, retaining valid input on recheck, visible field errors, distinguishing
  CRM save from approval, WebKit focus and the final decision summary. A scrolled
  footer can leave the heading above the viewport. The original heading remains
  reachable by scrolling back and the form keeps a bottom cancel action.
- The connected-workflows gate applies to this decision, without changing
  ManagerRecoveryDrawer. MF-01/03/06/09/10/11/12 were exercised in the affected
  approval paths above. MF-02/04/05/07/08 cover recovery choices outside this
  change. MF-13 role boundaries remain server-owned. This slice does not
  recertify every module combination. MF-14 CI is recorded on the draft PR.

## Limits

Keyboard activation, return focus, validation associations, accessible names
and viewport resizing were exercised. Physical devices, installed Safari,
a real on-screen keyboard, screen readers and native browser zoom were not
tested. No new claim is made about #679 or full release readiness. No
production data, migration, deployment or environment changes were needed.
The initial run includes the five listed images. Other synthetic captures
are in the local handoff archive, outside the repository.
