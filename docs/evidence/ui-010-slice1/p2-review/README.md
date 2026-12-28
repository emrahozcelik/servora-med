# UI-010 Slice 1 independent review follow-up

Review base: `dea8baa8420e00aef249ce8b032901f45c9e92d3`.
Corrective application and test source: `c868a44864a357606f3337afc2fa0acfe815996e`.
This is the follow-up to PR #660. The proposal ancestry already in that PR is
the decision record for this implementation. The four changes are limited to
Slice 1. The PR remains on MERGE HOLD pending the owner's review.

## Regression evidence

| Finding | Failure reproduced on the review base | Verified correction |
| --- | --- | --- |
| P2-1 | Reload fetched offsets `0, 1, 0` and discarded the selection from offset 1. | Adoption revalidates against the new version through the selected person. A calendar conflict or exhausted list explains unavailability. A request failure preserves the selection for retry. |
| P2-2 | CORRECT became permanently disabled on adoption with the same resolved customer. | A retained identity keeps the ready state. A new identity remounts and re-resolves the selector. A deliberate save uses the new job version. |
| P2-3 | No canonical GET occurred when a staff member opened the schedule editor. | Both 403 and 404 browser-component tests close the editor and show the terminal access result. In the real application the former assignee received a scoped 404 after reassignment. |
| P2-4 | Explicit retry, a version conflict, and a read that began before opening the form each replaced the user's time with the server time. | An untouched date follows the new record. A changed date, reason and choice stay in the draft. Same-field changes explain old and current dates. A new save is explicit. A confirmed write hydrates from the authoritative outcome. |

The realtime drain skips responses superseded by invalidations during the
read while retaining the existing bounded drain and mutation-epoch guards.
Tests cover receipt and reconciliation behavior, including the exact
ambiguous meeting request retry. The P2-4 conflict test checks the new
expected version on the next explicit save.

## Two real sessions

The two-session run uses isolated PostgreSQL 17 (`servora_med_test_ui010`, schema
081), real application login, real API writes and real SSE. A seeded STAFF user
opened the schedule editor. An ADMIN in the second browser context transferred
the work to a synthetic staff account. The transfer returned 200. The former
assignee received the invalidation and the canonical GET returned
`404 JOB_CARD_NOT_FOUND`. The page removed the form and rendered terminal
access feedback with zero writes from STAFF. HTTP 403 was exercised in the
component suite.

The race probe held one authentic HTTP 200 response while the editor opened
and two further invalidations arrived. It released that response unmodified
after the two newer updates. The recorded version sequence was 2, 4, 5.
The user time survived the first sequence. A subsequent update flowed into
an untouched time after the editor was reopened. The probe does not synthesize
realtime events.

- [STAFF/ADMIN observations](observations.json)
- [Current G-d/G-a/G-b observations](slice1-observations.json)
- [Current visual matrix measurements](visual-observations.json)

## Reproduce

Start the isolated Slice 1 stack on `127.0.0.1:5173` with seeded development
users. Supply `DEV_SEED_PASSWORD` through the local environment. Chromium
140.0.7339.186 used the Turkish locale and Europe/Istanbul timezone. The
P2 script runs at 1280 × 900 and uses fictional records.

```sh
cd web
OUT=/tmp/ui010-p2-runtime node ../docs/evidence/ui-010-slice1/p2-review/two-session.mjs
OUT=/tmp/ui010-slice1-runtime node ../docs/evidence/ui-010-slice1/probe.mjs
OUT=/tmp/ui010-slice1-visual node ../docs/evidence/ui-010-slice1/probe.mjs --visual
```

## Local checks and archive

- Full Vitest reached 305 files and 4,130 passing tests. The final source was
  rechecked with 277 focused tests spanning job detail, committed receipts,
  frozen meeting retry, candidate paging and customer readiness.
- The production build, 108-chunk bundle budget and full responsive smoke
  passed.
- Both STAFF/ADMIN runs produced byte-identical observations. Two independent
  G-d/G-a/G-b runs also produced byte-identical observations. The five-viewport
  matrix rendered all 50 captures. Representative schedule pages are in
  [screenshots](screenshots/).
- The [permanent ZIP assets](https://github.com/emrahozcelik/servora-med/releases/tag/ui-010-slice1-p2-evidence-c868a44)
  carry the CRC-verified PNGs and JSON. [SHA256SUMS.txt](SHA256SUMS.txt) hashes
  each archive input. The [ZIP checksum](ui010-slice1-p2-evidence.zip.sha256)
  matches the separately published sidecar. The archived observation files
  match the three JSON records linked above byte for byte.

The schedule runtime uses Chromium. The 200% layout case is a CSS text-size
simulation. Physical devices, actual 400% browser zoom and screen-reader
speech output remain outside this evidence.
