# PEOPLE-001 slice C — profile photo UI evidence (UI-003)

- Contract: [staff-avatar.md §5](../../features/staff-avatar.md#5-ui-slice-c), `DECISIONS.md` PEOPLE-001.
- Source: branch `docs/people-avatar-proposal`, slice C web changes on top of
  `f89bffa` (captured from the working tree before the slice C commit; the
  capture-relevant files are identical in that commit).
- Tool: the frozen S3-B harness `web/scripts/ui-009-s3b-audit.mjs`, unchanged.
  [capture-avatar.mjs](capture-avatar.mjs) appends rows through a module load
  hook (the same technique as the P-01 Final B capture), injects the signed-in
  user from the case's `/api/auth/me` answer and serves a synthetic 256 × 256
  PNG for `GET /api/users/:id/avatar`. Real React app, production CSS, owned Ant
  provider, Playwright headless Chromium.

## Run

```bash
cd web && S3B_OUT=.ui-evidence/people-001-avatar node ../docs/evidence/people-001-avatar/capture-avatar.mjs --rows PA1,PA2,PA3,PA4
```

## Cases

| Row | Screen | Roles | States |
| --- | --- | --- | --- |
| PA1 | `/settings/profile` | ADMIN, MANAGER, STAFF | no photo (+320 px, 200 % text), photo set, preview after choosing a file, remove confirmation |
| PA3 | `/settings/profile` | STAFF | photo set (+320 px, 200 % text) |
| PA2 | `/users/:id` (F11) | ADMIN | no photo (+320 px, 200 % text), photo set |
| PA4 | `/messages` (slice C3) | MANAGER, STAFF | participant photos on every other conversation (+320 px, 200 % text) |

Result: **40 / 40 CAPTURED, 0 BLOCKED**, no page errors and no unexpected API
requests. [Manifest with SHA-256 digests](manifest.json); raw PNG and probe
files stay local, like earlier S3-B runs.

Probe summary: no document overflow and no text under the minimum size in any
case. The only target under 44 CSS px is the pre-existing desktop shell
`Yeni iş` (43.59 px), identical on `main` and outside this slice (shell / P-14).
Keyboard probes ran on the primary states of every row.

The existing harness rows still pass on this branch: `--rows R07,R25` →
16 CAPTURED, 12 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED.

## Inspected views

- [Profile photo states at 390 × 844](profile-states-390.png): no photo with
  the D6 notice, photo set, preview with focus on `Fotoğrafı kaydet`, removal
  confirmation.
- [200 % text and F11 at 1440 × 960](text200-and-f11-1440.png): the photo
  region reflows without overflow; the shell menu shows the signed-in ADMIN's
  photo; F11 shows the target's photo with `Fotoğrafı kaldır`. The wrapped
  bottom navigation labels at 200 % text are the known P-14 / shell item.

## Messaging (slice C3)

`--rows PA4`: **8 / 8 CAPTURED, 0 BLOCKED**, no page errors, no unexpected
requests, no overflow; only the known desktop `Yeni iş` target at 43.59 px.
[Manifest](manifest-messaging.json) ·
[conversation list at 390 and 1440](messaging-participants.png): conversations
whose first other participant has a photo show it; the others keep initials.

## PR #643 review hardening (2026-12-09)

### Real browser → API (P2-2, real upload/read/remove)

[`web/scripts/people-avatar-browser-api-acceptance.mjs`](../../../web/scripts/people-avatar-browser-api-acceptance.mjs)
runs the real Fastify server (`server/dist`), PostgreSQL (its own migrated
schema in `TEST_DATABASE_URL`, dropped afterwards), the built web app and real
Chromium 140 / WebKit 26 through Playwright. No API mocks. A second origin on
the same server rewrites only versioned avatar GETs to the previous
`immutable` header, as a control in the same browser.

```bash
cd server && npm run build
cd web && npm run build && node scripts/people-avatar-browser-api-acceptance.mjs
```

[Results](browser-api/results.json) — `7cc5f41` (after the Final C merge; first run `9a1e60f`), clean tree, **7 / 7 PASS**:

| Row | Observed |
| --- | --- |
| BA1 | Chromium UI upload of a camera JPEG with ICC → `PUT 200`, body `image/webp` with only `VP8X` + `VP8 ` chunks, shell image decodes 256 × 256 ([1440](browser-api/ba1-chromium-profile-1440.png)) |
| BA2 | WebKit UI upload of a JPEG with EXIF + IRB → JPEG fallback, body markers only `APP0 SOF0 DHT DQT DRI SOS`, `PUT 200`, image decodes ([390](browser-api/ba2-webkit-profile-390.png)) |
| BA3 | Colleague in the same organization: `200`, `private, no-cache`; the repeat read reaches the server again |
| BA4 | Control (old header): after logout, for another organization's user and after ADMIN removal the cached photo still comes back `200` |
| BA5 | Current header: logout → `401`, other organization → `404`, after ADMIN removal → `404` |
| BA6 | Offboarding via the API while a colleague has the URL cached → `404`; offboarded user's session `401`; a stale PUT `401` |
| BA7 | WebKit UI removal → `DELETE 204`, `Fotoğraf yükle` returns, old URL `404` ([390](browser-api/ba7-webkit-removed-390.png)) |

### Real encoder fixtures (P2-3)

`server/tests/fixtures/avatar/browser/` holds unmodified Chromium 140 and
WebKit 26 `canvas.toBlob` output ([manifest](../../../server/tests/fixtures/avatar/browser/manifest.json));
`stripped/` holds the same files after `web/src/settings/avatar-metadata.ts`.
Before this change the server rejected three of the five raw encodes (all
Chromium WebP: `ICCP`; WebKit JPEG: `APP1` + `APP13`) and accepted Chromium
JPEG with an ICC `APP2`. Now every raw file is rejected, every stripped file
is accepted, and the web test checks stripping is byte-exact against the
committed copies. WebKit returns PNG for a WebP request (recorded in the
manifest, not stored).

### After the Final B merge (#642 → `96084e7`)

Captured on `96084e7` (main merged; `web/` and `server/` identical to that
commit, only this evidence folder untracked). Manifests and the comparison
output are in [`post-final-b/`](post-final-b/comparison.txt).

| Run | Result | Compared with | Differences |
| --- | --- | --- | --- |
| Final B capture, `S3B_ASSERT_VISIBLE=1`, `F10,F11B,F44B` | 107 / 107 `CAPTURED` | Final B `after` measurements (`measurements.json`) | 0 of 107 (flex direction, DOM/visual order, ≥ 44 px targets, hit tests, Tab, overflow, navigation overlap, button heights) |
| Frozen harness `R07,R25,R27,F34,F44` | 88 `CAPTURED`, 30 NA, 0 `BLOCKED` | Final B R27/F34 after (`77a730b`); this branch's R07/R25 before the merge | 0 of 66; 0 of 28 |
| `capture-avatar.mjs` `PA1–PA4` | 48 / 48 `CAPTURED` | This branch before the merge | 0 of 48 probes; all 96 PNGs byte-identical, so the inspected views above still apply |

F11's photo section sits outside `.form-actions`, so Final B's `.people-form`
action rules do not reach it; only the shared scroll-margin rule applies.

### After the Final C merge (#644 → `e0d9d5e`)

Main `4feb461` merged normally; Final C changed only `SaleCreate.tsx`, its
tests and evidence, with no file shared with this branch. Captured on
`e0d9d5e` / `2a8a505` (`web/` identical, clean tree). Manifests and output:
[`post-final-c/`](post-final-c/comparison.txt).

| Run | Result | Compared with | Differences |
| --- | --- | --- | --- |
| Final C capture, `S3B_ASSERT_VISIBLE=1`, `F02C-*`, `F03C-*` | 120 / 120 `CAPTURED` | Final C `after` measurements | 0 of 120 |
| Final B capture, `F10,F11B,F44B` | 107 / 107 `CAPTURED` | Final B `after` measurements | 0 of 107 |
| Frozen harness `R07,R20,R21,R25,R27,F34,F44` | 166 `CAPTURED`, 30 NA, 0 `BLOCKED` | The `96084e7` run above | 0 of 118 shared cases |
| `capture-avatar.mjs` `PA1–PA4` | 48 / 48 `CAPTURED` | The `96084e7` run above | 0 of 48; 96 / 96 PNGs byte-identical |

The first Final B attempt in this round lost its browser mid-run (25 cases
`BLOCKED`, "Target page, context or browser has been closed"); it was rerun
alone and the rerun is the one recorded.

## Not run

- Real Safari on macOS or iOS: WebKit 26 in Playwright covers the engine, not
  the shipping browser or iOS photo picker.
- Firefox: not installed in this Playwright cache, so its encoder output is
  not covered.
- Screen-reader audit beyond the harness keyboard probe and the unit tests for
  focus movement.
