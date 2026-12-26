# JOB-019 · Delayed responses and the bundle budget

Tested application commit `b68e6c419d54abbbe68fb51506233395c989abf2` on 26 December 2026.
Use the [local reproduction steps](../README.md#reproduction-and-coverage). Also run
`npm run bundle:check` and `npm run smoke:production-dist` in web after building.

## P2-02 · Response order

The [browser runner](../../../../web/scripts/callback-approval-browser.mjs) held the
first verification response across dialog dismissal, then approved a normal
visit through a new dialog. Each scenario used a separate synthetic visit in
PostgreSQL 17 and a real approval POST. The runner injected the delayed child
error and denied card responses. Both Chromium and WebKit passed all three.

| Response order | Required observation |
| --- | --- |
| Confirmed loss before a delayed successful approval response | [The card stayed closed](webkit-race-receipt-settled.png). The server completed the visit. |
| Receipt first, late child denial, first card 403 and current card 404 | [Access unavailable](webkit-race-denied-settled.png). Exactly two card reads. |
| Receipt first, late child denial, first card 403 and current authenticated read 200 | [Authorized card visible](chromium-race-allowed-settled.png). Exactly two card reads. |

Six [unit cases](../../../../web/tests/sale-pair-ui.test.tsx) additionally control a
different command (revision), late success after 401, 403 or 404, and a pending
access check that spans the receipt. The stale response cannot decide current
access. A serialized read settles it. The terminal view invalidates the previous
operation token before pending handlers can render their receipts.

## Verification

- Web and server builds passed. All 128 JavaScript chunks met the unchanged
  500,000-byte limit. JobDetail was 499,401 bytes and the contact editor loaded
  on demand was 2,979 bytes. Both production-dist smoke routes passed.
- 4,787 web tests passed. Each browser passed ten scenarios including the previous
  [contact checks](../contact-access/README.md). The [36 samples](checks.json)
  covered 332 target instances with zero overflow and no undersized measured
  targets. Negative access views were checked separately from the size sample.
- PM produced 123 captures. V3 passed all ten real HTTP cases. An earlier parallel
  run on `8169aea` timed out waiting for S1 history. Its isolated retry and the
  current run passed with the original timeout.
- [Checksums](SHA256SUMS) cover the selected screenshots and measurements.
  These local checks do not certify physical devices, assistive technology,
  ENG activation, archive integrity or production readiness.

## Contact editor keyboard acceptance

Tested application commit `541a12253f444207a65f18d814a79f20987a1bfa`.
Delaying the contact editor download reproduced the focus jump in Chromium
before the fix. The [browser runner](../../../../web/scripts/callback-approval-browser.mjs)
now activates the add button with Enter and holds the built JavaScript request.
Chromium and WebKit each passed all eleven scenarios with local HTTP sessions
and synthetic PostgreSQL 17 data, including these three checks.

| Case | Expected and observed |
| --- | --- |
| `lost-card` | Focus stayed on the verification container during loading and moved to the name field on completion. |
| `session` | Moving focus to Vazgeç during the delay kept it there after the form appeared. |
| `editor-error` | Aborting the download showed a retry message, preserved focus on Vazgeç, cleared the temporary tabindex and sent zero contact or approval writes. |

The 36 measurements and 332 target instances matched [checks.json](checks.json)
byte for byte. The web build, 4,787 tests, both smoke routes and the unchanged
500,000-byte budget passed. JobDetail measured 499,637 bytes. The contact
editor measured 2,979 bytes.
PM produced 123 captures and V3 passed all ten HTTP cases again. The device
and assistive technology limits above still apply.
