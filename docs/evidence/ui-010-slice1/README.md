# UI-010 Slice 1 verification

The [P2 review verification](p2-review/README.md) records the corrective
implementation and the current archive. The evidence below records the
initial Slice 1 review, before those corrections.

The rendered application and regression tests are at `dc39076`. Captured 2026-12-10 in Chromium 140.0.7339.186,
with Turkish locale, Europe/Istanbul timezone, and reduced motion. The
isolated PostgreSQL 17 database was `servora_med_test_ui010`, migration 081.

## Two authenticated sessions

The manager used the real browser UI. An administrator in a second browser
context independently changed the same synthetic JobCard using the local
application API. Login, version checks, PostgreSQL, and realtime SSE used the
running local application. Only G-b's first detail GET was intercepted to
return HTTP 503. The setup script creates fictional jobs with a planned start
relative to the local capture time.

| Case | Verified behavior |
| --- | --- |
| G-d | Realtime update locked F40. Keyboard reload kept the same drawer, decision and note, announced adoption and focused the enabled submit. Zero writes preceded confirmation. The explicit confirmation sent one rejection with the preserved note. |
| G-a | The page deferred the read while the record editor was open. Cancelling the editor applied the other session's description and announced the refreshed record. |
| G-b | With both editors closed, the failed read showed `Güncel bilgiler yüklenemedi.` and `Tekrar dene`. One explicit retry applied the new record. |

The two 390 × 844 runtime observations files were byte-identical. See
[two-session observations](two-session-observations.json).

## UI-003 rendered capture

The same application was exercised at 320 × 800, 390 × 844, 768 × 1024
and 1440 × 900, plus 390 × 844 with CSS root text size at 200%. Each run
captured seven feedback states and checked zero **document** horizontal
overflow at those states. Three additional action captures per viewport
show the reload, replacement submit, and retry after scrolling to the control. The F40 conflict list showed the concurrently
changed title and preserved the manager's title. When a separate session
resolved the change request, reloading cleared the invalid decision and
left all alternatives unselected. Enter activated reload, and Tab and
Shift+Tab stayed inside the drawer after adoption. Each primary control was
fully in the viewport, focused, and hit-testable after scrolling. Enter
activated both the stale reload and the page retry. The removed-decision
submit stayed disabled until the manager selected an available replacement.

- [Representative screenshots](screenshots/)
- [Visual observations](visual-observations.json)
- [SHA-256 manifest for all 50 captures](visual-capture-sha256.txt)

The 200% run simulated text enlargement with `html { font-size: 200% }`.
Actual 400% browser zoom, assistive-technology speech output, physical
devices, and a Slice 1 WebKit run were not exercised. The separate responsive
smoke suite includes its own Chromium and WebKit cases. These observations
cover the changed screens and states in Slice 1.

## Reproduce

Start the local application on `127.0.0.1:5173`, with its API pointed at the
isolated `servora_med_test_ui010` database and the seeded development users.
Load `DEV_SEED_PASSWORD` from the local environment. The runner creates
synthetic records and writes captures to `OUT`.

```sh
cd web
OUT=/tmp/ui010-runtime node ../docs/evidence/ui-010-slice1/probe.mjs
OUT=/tmp/ui010-visual node ../docs/evidence/ui-010-slice1/probe.mjs --visual
```

## Web checks

- 305 Vitest files, 4,119 tests passed.
- Production web build passed, including TypeScript.
- Bundle budget passed for all 108 JavaScript chunks.
- The full responsive smoke command passed.

## Independent visual review

| Hydrogen High run | Disposition |
| --- | --- |
| `20261210-122026-hydrogen-49e7` | Requested follow-up on the stale outcome preview and apparent clipping of actions in feedback-focused captures. |
| `20261210-122720-hydrogen-8a68` | PASS on the corrected preview, reachable reload/retry/replacement actions, and removed decision state. Seven final captures and five measured configurations were checked. |

The follow-up confirmed that scrolling brought each changed action fully into
the viewport. The removed-decision submit was also asserted disabled in
Vitest and the browser before selecting a replacement. The reviewer flagged
scroll-edge clipping of off-target content, mobile navigation wrapping in the
200% simulation, a partially visible quick-date chip, and a focus ring on the
reload button that was less distinct than the retry ring in the capture.
These were non-blocking for the scoped review.
