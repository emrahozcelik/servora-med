# User profile photos (PEOPLE-001)

Status: **accepted by the product owner on 2026-12-08** (`DECISIONS.md`
PEOPLE-001, decisions D1–D6 as recommended).
Rollout: source/PR implementation in slices (§7), each with its own PR, tests
and Hosted CI. Production migration and deployment were separate; the owner lifted
the HOLD and migration 081 shipped in R1 on 2026-12-10 (`a273411`).

## 1. Scope exception

Photo upload was out of scope:

- `PRODUCT_REQUIREMENTS.md` "Out of Scope": "Attachments and file upload in the
  pilot core".
- `SERVORA_MED_ARCHITECTURE_PLAN.md` §16: "attachment upload in pilot core".
- `DESIGN.md` "Avatar and Badge": image upload "gated by storage and
  image-security requirements".

PEOPLE-001 opens one narrow exception: **one profile photo per user**, under
the storage and image-security requirements below. General attachment upload
(JobCard, CRM, delivery, messaging, documents) stays out of scope.

## 2. What already exists

- `web/src/ui/antd/UserAvatar.tsx` is the owned avatar (`name`, `size`,
  optional `src`) with initials fallback. Consumers: `AppShell`,
  `ShellUserMenu`, `SettingsPages`, `MessagingPage`.
- No upload endpoint, multipart parser or file store exists in `server/`.
- The production release must stay free of native dependencies
  (`linux-compat` evidence), which rules out `sharp`-style server-side image
  processing.

## 3. Policy (accepted)

1. **One photo per user**, owned by the user record (not the staff profile),
   so ADMIN and MANAGER accounts can have one too. Initials remain the
   fallback everywhere. (D1)
2. **Storage** in PostgreSQL. (D2)
3. **Visibility:** any authenticated active user of the same organization may
   read a photo. The photo reveals no profile data, so this is intentionally
   wider than staff-profile visibility. (D3)
4. **Upload (PL-03B):** self or an ADMIN for an active user in the same organization. **Removal:** the user for
   their own photo, or an ADMIN for any user in the organization. Backend
   enforced. (D4)
5. **Offboarding** deletes the photo in the offboarding transaction (slice D).
   Permanent user deletion removes it with the user row. Avatar audit events
   are technical, like `USER_PASSWORD_RESET`: they do not count as business
   history for permanent-deletion eligibility and are detached from a deleted
   actor. (D5)
6. **Notice:** before the first upload the UI shows a short notice
   (draft text in §5). The owner may revise the wording with legal advice
   without reopening this contract. (D6)
7. **Audit:** `USER_AVATAR_SET` and `USER_AVATAR_REMOVED` audit events
   (subject `USER`) commit in the same transaction as the change. They carry
   `contentType`, `byteSize` and `sha256`, never the image bytes. Images are
   never logged.

## 4. Slice B backend contract

### Storage — migration `081_user_avatars`

```sql
CREATE TABLE user_avatars (
  organization_id UUID NOT NULL,
  user_id UUID PRIMARY KEY,
  content_type VARCHAR(16) NOT NULL CHECK (content_type IN ('image/webp', 'image/jpeg')),
  image BYTEA NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 204800 AND byte_size = octet_length(image)),
  sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, user_id) REFERENCES users (organization_id, id) ON DELETE CASCADE
);
```

The migration also widens `audit_events_event_type_check` (latest definition
in `061_weekly_report_removal.sql`) with `USER_AVATAR_SET` and
`USER_AVATAR_REMOVED`. Being in PostgreSQL, avatars are covered by the
existing backup/restore chain with no change.

### Image validation (pure TypeScript, no dependency)

`server/src/modules/people/avatar-image.ts` exports a validator that returns
`{ contentType, width, height }` or throws `AVATAR_INVALID_IMAGE` (400):

- Declared `Content-Type` is `image/webp` or `image/jpeg`; magic bytes match.
- 1 to 204 800 bytes (requests above the limit get 413 from the body limit).
- Exactly 256 × 256 pixels, read from the image header.
- **JPEG:** the whole file is walked, not only the headers before the first
  scan: entropy-coded data is skipped (byte stuffing, `RST0`–`RST7`, fill
  bytes) and every marker before, between and after scans must be on an
  allowlist — a thumbnail-free JFIF `APP0` as the first segment, `DQT`,
  `DHT`, `DRI` (length 4), one `SOF0`/`SOF1`/`SOF2` (8-bit, 1 or 3
  components, exact length) and `SOS` (1 to the frame's component count,
  exact length, after a `DQT`). Every other marker fails: `APP1`–`APP15`
  (EXIF/XMP, ICC and MPF in `APP2`, Photoshop IRB, Adobe), `COM`,
  `DNL`, `DAC` and the arithmetic, lossless and hierarchical SOFs. The first
  `EOI` must be the last two bytes, so nothing can follow the image.
- **WebP:** `RIFF` size equals the buffer length minus 8 and the length is
  even; `WEBP` form type. Exactly two layouts are accepted: the simple
  format (one `VP8 ` or `VP8L` chunk) and `VP8X [ALPH] VP8 |VP8L`. `VP8X` is
  10 bytes, its ICC, EXIF, XMP, animation and reserved bits are zero, its
  reserved bytes are zero, and its canvas equals the bitstream size. `ALPH`
  needs the alpha flag, precedes a lossy `VP8 ` bitstream and has zero
  reserved bits. `VP8 ` must be a shown key frame with start code
  `9D 01 2A`, a non-empty first partition inside the chunk and no scaling
  bits; `VP8L` has signature `2F` and version 0. `ICCP`, `EXIF`, `XMP `,
  `ANIM`, `ANMF` and unknown chunks fail.

**Scope of the check.** This is container and header validation, not image
decoding: the server proves the declared type, the size limit, the
256 × 256 dimensions from the headers, the absence of metadata segments and
chunks, and a well-formed segment/chunk structure. It does not decode the
entropy-coded JPEG scans or the VP8/VP8L bitstream, so it cannot prove that
every pixel decodes, and it neither re-encodes nor normalizes the bytes.
Stored bytes are served only as `image/webp` or `image/jpeg` with `nosniff`
and `Content-Disposition: inline`, and only to the same organization (D3).
Full decoding would need a native image library, which D2 excludes.

ICC profiles are metadata under D2 and are rejected in both formats
(PR #643 review P2-3; JPEG `APP2` was accepted before, WebP `ICCP` was not).

**Client metadata stripping.** Real canvas encoders add metadata of their
own: Chromium 140 writes an sRGB ICC profile (WebP `ICCP`, JPEG `APP2`) and
WebKit 26 writes EXIF (`APP1`) and a Photoshop IRB (`APP13`); WebKit has no
WebP encoder, so it takes the JPEG fallback. `web/src/settings/avatar-metadata.ts`
removes those segments/chunks (and clears the matching `VP8X` flags) from the
re-encoded bytes without decoding pixels, before the 200 KB check and the
upload. The canvas is sRGB, so dropping the sRGB profile does not change the
rendering. The server stays the authority and rejects anything left.
Real encoder output, raw and stripped, is committed in
`server/tests/fixtures/avatar/` (generator:
`web/scripts/people-avatar-browser-fixtures.mjs`).

### HTTP

| Method and path | Who | Behaviour |
| --- | --- | --- |
| `PUT /api/users/:userId/avatar` | self or same-organization ADMIN, active target | Raw body, `Content-Type: image/webp` or `image/jpeg`, body limit 204 800 bytes. Validates, then replaces the photo under the `users` row lock that offboarding also takes; `isActive` is re-read after the lock, so a PUT that waited behind an offboarding fails with `409 USER_INACTIVE` and cannot recreate the photo (PR #643 review P2-1). If the stored `sha256` already equals the new one, nothing changes and no audit is written (idempotent replay). Returns `200 { avatarVersion: <sha256> }`. Rate limited: 20/min per session (key = hashed session cookie, like change-password), PUT and DELETE counted separately. |
| `DELETE /api/users/:userId/avatar` | the user themself, or ADMIN of the same organization | Deletes under the same lock and writes `USER_AVATAR_REMOVED`. Deleting a missing photo returns `204` with no audit (idempotent). |
| `GET /api/users/:userId/avatar` | any authenticated user of the same organization | `200` with the stored bytes, `Content-Type` from the row, `ETag: "<sha256>"`, `Cache-Control: private, no-cache` for every response (see *Cache contract*); `If-None-Match` → `304`; `X-Content-Type-Options: nosniff`; `Content-Disposition: inline`. `404 AVATAR_NOT_FOUND` when there is no photo or the user is in another organization. |

PUT and DELETE use content-addressed idempotency (same bytes → same
`sha256` → same state) instead of `clientActionId`: replaying either command
cannot create a duplicate side effect. Concurrent different uploads serialize
on the user row lock; the last committed photo wins, and each change has its
own audit row.

### Cache contract (PR #643 review P2-2)

`?v=<avatarVersion>` only keys the browser cache entry to one photo version;
it does not make the response immutable. Every read is `private, no-cache`
with the `sha256` ETag, so the browser may keep the bytes but must ask the
server before each use, and the server re-checks the session, the
organization and the row. A matching ETag costs a `304` without a body.

Verified in real Chromium and WebKit against the real server
([browser → API evidence](../evidence/people-001-avatar/browser-api/results.json)):

| After | Old URL in the same browser |
| --- | --- |
| Logout | `401` |
| Sign-in as a user of another organization | `404` |
| ADMIN removal (colleague had it cached) | `404` |
| Offboarding (colleague had it cached) | `404`; the offboarded user's session is `401` |

The previous `private, max-age=31536000, immutable` header served the cached
photo with `200` in the first three rows (control origin in the same run).

**Residual risk — accepted by the product owner on 2026-12-09** (PR #643
re-review): the bytes of a photo that was shown may stay in the browser's
disk cache until the browser evicts them. They are not shown again without
the server's approval (the table above). Clearing the HTTP cache at logout
(`Clear-Site-Data: "cache"`) would also drop the app's own cached assets and
belongs to the auth logout contract; it is not part of PEOPLE-001 and stays
a separate follow-up.

Errors: `AVATAR_INVALID_IMAGE` 400, `UNSUPPORTED_MEDIA_TYPE` 415,
`PAYLOAD_TOO_LARGE` 413 (Fastify body-parser 413/415 are mapped by a
`peopleRoutes`-scoped error handler; everything else keeps the shared
mapping), `FORBIDDEN` 403, `USER_NOT_FOUND` / `AVATAR_NOT_FOUND`
404, `USER_INACTIVE` 409. Messages are Turkish and contain no internals.

### Out of slice B

DTO `avatarVersion` on user/staff/session/messaging payloads moves to slice C,
where each consumer is wired and evidenced. Offboarding deletion is slice D.

## 5. UI (slice C)

### Screen spec (UI-009 preflight)

**`/settings/profile` — `ProfileSettingsPage`** (settings detail; patterns
P-01, P-02; decision surfaces from DESIGN.md "Decision forms").

Regions in logical order: `PageHeader` "Profil" → `SettingsTabs` →
`OperationalCard` "Profil bilgileri": profile header (`UserAvatar` large with
`src`, name, role) → **profile photo region** → `RecordDescriptions` → hint.

- Photo region, no photo: notice (D6) and one primary `Fotoğraf yükle`.
- Photo region, photo set: secondary `Fotoğrafı değiştir` and
  `Fotoğrafı kaldır` through `CompactConfirmationAction` (short input-free
  confirmation; destructive-styled trigger, never preselected).
- Choosing a file opens an inline preview step in the same region (no modal):
  the browser center-crops to a square, re-encodes to 256 × 256 WebP (JPEG
  where WebP encoding is unavailable, lowering quality until ≤ 200 KB) and
  shows the result at the large avatar size with a P-01 footer
  `Vazgeç` → `Fotoğrafı kaydet`. Center crop has no drag interaction, so the
  step is fully keyboard-operable.
- States: processing the file, preview, saving (buttons disabled,
  `Kaydediliyor…`), success (`role="status"`: `Profil fotoğrafı güncellendi.` /
  `Profil fotoğrafı kaldırıldı.`), definitive error (`role="alert"`, focused,
  Turkish reason), unreadable or unsupported file and source over 15 MB
  (client-side error, nothing sent). A network failure leaves the preview in
  place with a manual retry; nothing is resent automatically (PUT is
  idempotent by content, so a manual retry is safe).
- After success the shell re-reads `/api/auth/me` so the shell and menu
  avatars update.
- Hint copy: `Ad, e-posta ve rol bilgileriniz kuruluş yöneticiniz tarafından
  yönetilir. Profil fotoğrafınızı kendiniz değiştirebilirsiniz.`
- Notice (D6): `Profil fotoğrafınız organizasyondaki kullanıcılara adınızın
  yanında gösterilir. Fotoğrafı istediğiniz zaman kaldırabilirsiniz; işten
  ayrılışınızda silinir.`

**`/users/:id` — `UserDetailView` (F11), ADMIN only.** A `Profil fotoğrafı`
section after `Temel bilgiler`: the avatar and, when a photo exists,
`Fotoğrafı kaldır` via `CompactConfirmationAction`; otherwise the text
`Profil fotoğrafı yok.` For active targets, ADMIN can upload or replace a photo here and on the staff profile. Both use the profile crop controls and explain organization visibility and offboarding deletion before the first upload. The audit records the signed-in ADMIN as actor and the target as subject.

**Display.** `avatarVersion: string | null` is added to `/api/auth/me` and to
the people user DTOs (`/api/users`, `/api/users/:id`). `AppShell`,
`ShellUserMenu`, `ProfileSettingsPage` and F11 pass
`/api/users/:id/avatar?v=<avatarVersion>` as `src`; `alt` stays the user's
name; initials show while loading, on error and when there is no photo.
Messaging (slice C3): `ConversationParticipantSummary` gains `avatarVersion`
(the conversation list and the participant read), and the conversation list
avatar shows the first other participant's photo. Messaging still reads only
the photo version of users who share the conversation; the image itself is
served by the people endpoint under D3. The staff directory does not render
avatars today and stays unchanged. No presence or "online" indication.

Evidence: UI-003 Playwright captures of both screens at 390 and 1440, 200 %
text, keyboard path through upload preview and removal confirmation.

## 6. Owner decisions (resolved 2026-12-08)

| ID | Question | Decision |
| --- | --- | --- |
| D1 | Open this narrow exception? | Yes, avatar only, `DECISIONS.md` PEOPLE-001 |
| D2 | Storage | PostgreSQL `BYTEA` |
| D3 | Visibility | Whole organization (authenticated users) |
| D4 | Who uploads | Self or same-organization ADMIN uploads for active targets (PL-03B). Removal remains self or ADMIN. |
| D5 | On offboarding | Delete |
| D6 | Notice | Short notice before first upload; wording may be refined with legal advice |

## 7. Slices (each needs its own PR, tests and Hosted CI)

1. **A — Contract and decision** (this document, PEOPLE-001). Done.
2. **B — Backend** (implemented 2026-12-08, PR #643): migration 081, validator with unit tests
   (valid WebP/JPEG, oversize, wrong magic, EXIF/XMP, ICCP, animation,
   wrong dimensions, truncated), PUT/DELETE/GET with role, organization,
   idempotent-replay, audit and caching tests.
3. **C — Web and DTOs** (implemented 2026-12-08, PR #643; [evidence](../evidence/people-001-avatar/README.md)): `avatarVersion` on user, session and
   messaging participant payloads, settings upload/crop/remove with client
   metadata stripping, `UserAvatar` wiring in `AppShell`, `ShellUserMenu`,
   settings and F11, ADMIN remove on F11, and (C3) the messaging conversation
   list showing the first other participant's photo. The staff directory and
   the message thread do not render avatars and keep their current UI. UI-003
   rendered evidence (390/1440, 200% text, keyboard) and a real browser → API
   acceptance in Chromium and WebKit.
4. **D — Offboarding and restore** (implemented 2026-12-08, PR #643): the
   offboarding transaction deletes the photo and writes `USER_AVATAR_REMOVED`
   (metadata `reason: OFFBOARDING`) next to `USER_OFFBOARDED`; the response,
   plan hash and idempotent replay are unchanged. The backup/restore acceptance
   test restores `user_avatars` byte for byte. Deactivating an ADMIN or MANAGER
   account (not offboarding) keeps the photo.

Production shipped in R1 on 2026-12-10 through the normal deployment gates.
