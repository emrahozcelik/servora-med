# UI-010 pre-implementation evidence — two-session reproduction (`G-d`, `G-a`, `G-b`)

Owner request (2026-12-10): reproduce `G-d` on the active `F40` drawer with two
independent sessions, and verify `G-a` and `G-b` separately, **before** any
implementation. Observation only; no product code was changed.

## Setup

- Product code: branch `docs/ui-clean-state-auto-refresh-proposal` at `6cf87f3`;
  `web/` and `server/` identical to `main` `788b8d8` (`git diff origin/main HEAD -- web server` empty).
- Real local stack: built server (`server/dist`) on `127.0.0.1:3000`, Vite dev
  server on `127.0.0.1:5173` (proxies `/api`, realtime over SSE), PostgreSQL 17
  database `servora_med_test_ui010` provisioned with `npm run test:db -- provision`
  (migration head `081`) and seeded with `db:seed:dev` users. Local-only overrides:
  `HEALTH_SCHEMA_VERSION=081_user_avatars`, `LOGIN_RATE_LIMIT_MAX=1000`, and the
  seeded users' first-login password change cleared in that test database.
- Chromium (Playwright `1.55.1`), viewport `390x844`.
- Two independent browser contexts, each with its own login and cookies:
  **A = MANAGER** (observed screen), **B = ADMIN** (changes the same job through
  the product API from its own page, using its own `expectedVersion`).
- Each scenario uses a fresh `GENERAL_TASK` assigned to the seeded Staff user,
  who opens a change request ([`setup.mjs`](setup.mjs)); that is the `F40`
  admission path (`RESOLVE_CHANGE_REQUEST`). The seeded task type gets no
  assignment offer, so the offer path was not exercised.
- Script: [`two-session-probe.mjs`](two-session-probe.mjs). Results:
  [`observations.json`](observations.json); screenshots in [`screenshots/`](screenshots/).
- Repeatability: two runs with the corrected probe produced identical scenario
  observations (only timestamps differ).

## Results

| Gap | Steps | Observed | Verdict |
| --- | --- | --- | --- |
| `G-d` | A opens `F40`, selects *Talebi reddet* and types a note; B changes the description (version `1 → 2`) | The drawer stays open with the selection and note, but **locks**: the decision radios and the note become disabled (inside a disabled `fieldset`). It shows *"İş başka bir işlemle güncellendi. Devam etmek için güncel bilgileri inceleyip formu yeniden açın."* and the primary button turns into *En güncel bilgileri yükle*. No page-level notice. Pressing it **closes the drawer**. Reopening shows the default *Farklı bir zaman belirle* and an empty note: **the selection and note are lost**. | **Reproduced** |
| `G-a` | A opens *Görevi düzenle*; B changes the description; A presses *Vazgeç* | While editing: page notice *"Bu iş başka bir oturumda güncellendi. Açık düzenlemeniz korunuyor."* After *Vazgeç* (5 s): editor closed, **notice still shown**, new description **not** loaded. Only the button loads it. | **Reproduced** |
| `G-b` | Nothing open on A; A's job detail `GET` is failed with `503` (Playwright route, A only); B changes the description | One failed background read. A shows *"…Açık düzenlemeniz korunuyor."* + *En güncel bilgileri yükle* although **no editor or drawer is open**, and no text says the update could not be loaded. | **Reproduced** |

Screens: `g-d-1-drawer-before`, `g-d-2-drawer-after-change`, `g-d-3-after-reload`,
`g-d-4-after-reopen`; `g-a-1-editor-open-notice`, `g-a-2-after-cancel`,
`g-a-3-after-button`; `g-b-1-read-failed-notice`.

## Measurement note

The first published run checked `input.disabled`, which stays `false` for a
control inside a disabled `<fieldset>`; it wrongly suggested the drawer did not
lock. The probe now uses `:disabled`. Two later runs (`observations.json`)
confirm the source reading: after B's change the radios and the note are
disabled (`radiosDisabled: true`, `noteDisabled: true`).

## Not covered

- The assignment-offer path into `F40` (no offer on the seeded task type).
- The `409 VERSION_CONFLICT` path on a drawer submit (B changed the job before A
  submitted; A never submitted).
- Other viewports, WebKit, assistive technology. Not UI-003 acceptance evidence
  for an implementation; it documents today's behaviour.
