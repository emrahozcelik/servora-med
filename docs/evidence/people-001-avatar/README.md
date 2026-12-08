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

## Not run

- Real browser upload end to end against the server (the server side is
  covered by `server/tests/user-avatar-postgres.test.ts`).
- Safari's JPEG fallback path in a real Safari (covered by unit tests of
  `web/src/settings/avatar-image.ts`).
- Screen-reader audit beyond the harness keyboard probe and the unit tests for
  focus movement.
