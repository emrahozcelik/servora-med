# Staff outcome reply recovery

On base `036b79e2ecc1f2d2082eed757c73ae00906ba732`, a successful focus
refresh preserved all eight phone drafts. A 503 followed by a successful
read cleared all eight. The follow-up changes the [editor](../../../web/src/jobs/OutcomeReview.tsx)
and [job detail](../../../web/src/JobDetail.tsx). The captured Git blobs are
`87c3c6b42cdb242647b87d7f0012f25eac366f42` and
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

## Held keys, pointer release and choice focus

Run the [keyboard regression](../../../web/scripts/outcome-reply-keyboard.mjs)
with `node scripts/outcome-reply-keyboard.mjs` from web. It mounts the
editor and realtime provider in Strict Mode with an intercepted API.
Chromium sent a synthetic POST when Enter repeated after retry on
`db95029`. With submit already focused on `307cb7c`, both engines
sent a POST when Enter repeated after verification. An Enter-only guard
still allowed Space release to post in both engines.

Nine checks per engine cover Enter on submit, Space with and without
repeat, Enter on retry, choice removal, a disabled choice after a failed
read, cancellation during a pending read and two mouse releases. Start
a mouse press on blocked submit during a pending read or after a 503.
Follow the button as it moves and verify the hit target before release.
All activation cases require zero writes until a fresh press, then exactly
one POST to the expected endpoint with the original review identity and
decision. Check again after the canonical read. The retry check also
verifies that focus moves to the preview heading.

The JobDetailScreen tests cover pending card reloads for staff and
managers. A successful reload can remove the entire panel. In that case
the card heading receives focus. A failed reload returns focus to retry.
Focus moved elsewhere by the user stays there.

The AppShell driver ran another 56 cases across the seven settings above
and both engines. For delivery and meeting declarations it held Enter
through a delayed read, repeated it twice, then released it and checked
the unchanged draft and zero writes. A new press posted once. For
negative replies it checked [focus after a review change](radio-closed.png)
and [cancellation before choices disappear](cancel-pending.png), including
a failed read that moves focus to retry. Neither path wrote data. The
center of each focused notice was visible, including at 200% text size
and in the short viewport.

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
