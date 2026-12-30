# Staff outcome reply recovery

On base `036b79e2ecc1f2d2082eed757c73ae00906ba732`, a successful focus
refresh preserved all eight phone drafts. A 503 followed by a successful
read cleared all eight. The follow-up changes the [editor](../../../web/src/jobs/OutcomeReview.tsx)
and [job detail](../../../web/src/JobDetail.tsx). The captured Git blobs are
`e309e5d05dd08a69f775352ff9e08c5f1b11c4ff` and
`2bc300f096cd47f3f7e0779b66052f501116a5af`, respectively.

## Screen and controls

The job detail keeps its lifecycle, outcome context, choices, inline fields,
preview and commands in that order. The existing OutcomeFields editor places
a read error and secondary retry beside its actions. P-01, P-02 and P-07
apply. P-14 stays in place. No shared control or style changes.

Open a staff reply on a past delivery or meeting with an expired offer.
Complete the fields. Refresh on window focus with unchanged data, then
simulate a 503 or abort the read. Verify that Enter on submit makes no
request. Use **Tekrar dene** and hold the GET. Verify that Enter still
cannot post. Return the same authorized review. Compare all input values
and submit once. Check the single POST payload and wait for the editor
to close after the simulated receipt.

* On the phone, compare [failure](phone-4-retry.png), [pending](pending.png),
  [verified](verified.png) and [meeting in WebKit](meeting-webkit.png).
* Chromium retry views cover [320 × 800](small-mobile.png),
  [768 × 1024](tablet.png), [1440 × 900](desktop.png),
  [200% root text](text-200.png), [320 × 225 at DPR 4](reflow-400-equivalent.png)
  and [reduced motion](reduced-motion.png). Phone, text and motion use 390 × 844.
  Short viewports require vertical scrolling.
* The [measurements](measurements.csv) cover 56 synthetic checks across
  Chromium 140.0.7339.186 and WebKit 26.0. Each setting covers a four-line
  delivery, partial delivery, meeting declaration and negative meeting reply.
  The retry target was at least 117 × 47 CSS px. All center hit tests passed.
  Document overflow was zero. Fieldset width differed by up to one CSS px
  at double text size.
* Keyboard checks covered the focused submit through revalidation and
  the handoff from retry. Independent review identified focus loss on cancel
  while the radio group was disabled. Both engines verified that cancel now
  focuses the available reload button on the phone.

## Card changes and keyboard recovery

The temporary AppShell driver ran 20 additional cases across both engines
at 390 × 844 and 1440 × 900. Each engine and size covered five cases.

1. Return a [newer card version](new-version.png) on retry for a delivery.
   Fail the first explicit card read and verify the draft remains locked.
   Succeed on the second attempt. The [updated card](reloaded.png) explains
   the closure and a fresh choice starts with empty fields.
2. Repeat the version change with a meeting declaration.
3. Change only the review version on a partial answer. Check the
   [closure notice](review-changed.png) and focus.
4. Repeat Enter after a fast retry of a negative meeting reply. Verify
   zero writes. Focus a visible control outside the reply and change the
   review in the background. The outside control keeps focus.
5. As a manager on an accepted card, return a newer outcome version
   without a staff draft and reload the canonical card. The separate
   management recovery drawer remains unchanged.

The [keyboard regression](../../../web/scripts/outcome-reply-keyboard.mjs)
runs with `node scripts/outcome-reply-keyboard.mjs` from web. It mounts the
real editor and realtime provider with an intercepted API. On `db95029`,
Chromium sent a synthetic POST on the second Enter keydown before keyup.
Both engines now keep focus on the preview heading after retry. The test
requires zero writes until an explicit confirmation, then exactly one POST.

## Reproduction and limits

Run `npm test -- --run tests/outcome-review.test.tsx` from web for the
[permanent regressions](../../../web/tests/outcome-review.test.tsx), including
access loss, superseded reviews and repeated failures.

The temporary Playwright driver adapted the existing
[AppShell fixture](../../../web/scripts/connected-workflows-recovery-acceptance.mjs)
with synthetic authentication, job and outcome API routes. It used local Vite,
tr-TR, Europe/Istanbul, a fixed 2026-11-26T11:00:00Z clock, disabled EventSource
and explicit focus events. It used the wheel on compact screens and the native
date-time input on desktop. The initial desktop run looked for the compact
picker and was rerun with the native control. Captures above are selected
viewport images from the passing runs. Physical devices, screen readers,
real push events and live submissions were outside this check.
