# Staff avatar photos (PEOPLE-AVATAR)

Status: **PROPOSED — pending owner decisions (§6).** No implementation is
authorized by this document until the owner accepts it and a `DECISIONS.md`
record is added.
Rollout: source/PR implementation in slices (§7); production migration and
deployment are separate.

## 1. Why this needs a decision

Photo upload is currently out of scope:

- `PRODUCT_REQUIREMENTS.md` "Out of Scope" lists "Attachments and file upload
  in the pilot core".
- `SERVORA_MED_ARCHITECTURE_PLAN.md` §16 lists "attachment upload in pilot
  core" as explicitly out of scope.
- `DESIGN.md` "Avatar and Badge": "Use an owned Avatar with initials fallback.
  Image upload remains gated by storage and image-security requirements."

This contract defines those storage and image-security requirements for one
narrow case — one profile photo per user — and does **not** open general
attachment upload. JobCard, CRM, delivery or message attachments stay out of
scope.

## 2. What already exists

- `web/src/ui/antd/UserAvatar.tsx` is the owned avatar (`name`, `size`,
  optional `src`) with initials fallback. Consumers: `AppShell`,
  `ShellUserMenu`, `SettingsPages`, `MessagingPage`.
- `staff_profiles` (migration 003) holds title, phone, region and manager with
  optimistic `version`. Users without a staff profile (ADMIN/MANAGER) exist.
- No upload endpoint, multipart parser or file store exists in `server/`.
  The backup module uses R2 for backup archives only.
- Production release must stay free of native dependencies (`linux-compat`
  evidence), which rules out `sharp`-style server-side image processing.

## 3. Proposed policy

1. **One photo per user**, owned by the user record (not the staff profile),
   so ADMIN and MANAGER accounts can have one too. Initials remain the
   fallback everywhere.
2. **Who may change it:** the user for their own photo; ADMIN for any user in
   the organization (e.g. removing an inappropriate photo). Backend enforced.
3. **Who may see it:** any authenticated user of the same organization, because
   the photo appears in shared surfaces (messaging, assignment, shell). This is
   narrower than "profile visibility": the photo reveals no profile data.
   *(Owner decision D3.)*
4. **Removal** is always allowed and returns to initials. Offboarding removes
   the photo (or the owner decides to retain it for history — D5).
5. **Audit:** set/remove writes an activity record in the same transaction
   (actor, target, action). The image bytes are never logged.

## 4. Storage and image security (proposed)

- **Client prepares, server verifies.** The browser crops to a square and
  re-encodes to WebP (fallback JPEG) at 256×256 via canvas. Re-encoding
  drops EXIF/GPS metadata. The server does not trust this.
- **Server checks:** authenticated, same organization, role rule; body is the
  raw image (`Content-Type: image/webp` or `image/jpeg`), size ≤ 200 KB;
  magic bytes match the declared type; dimensions parsed from the header are
  exactly 256×256; JPEG with APP1/EXIF segments or WebP with an `EXIF`/`XMP `
  chunk is rejected. Pure TypeScript header parsing, no native dependency.
- **Store in PostgreSQL** in a new `user_avatars` table (`organization_id`,
  `user_id` unique, `content_type`, `bytes BYTEA`, `sha256`, `byte_size`,
  `version`, `updated_by`, timestamps). Reason: automatically covered by the
  existing backup/restore chain, transactional with the audit record, no new
  infrastructure. At ≤ 200 KB × users this is negligible.
- **Serving:** `GET /api/users/:id/avatar` behind normal session auth and
  organization scoping, `Cache-Control: private, max-age=…` with an `ETag`
  equal to `sha256`; `X-Content-Type-Options: nosniff`;
  `Content-Disposition: inline`. Never a public URL or a URL with a secret.
  User DTOs gain `avatarVersion: string | null` so the client builds
  `/api/users/:id/avatar?v=<sha>` and caches safely.
- **Rate limit** the write endpoint like other mutating auth-sensitive routes.
- **Idempotency:** `PUT` with `clientActionId` and `expectedVersion`, per
  `SERVORA_MED_API_DRAFT.md` conventions; `DELETE` likewise.

## 5. UI (proposed)

- Own photo: `Ayarlar → Profil` (existing `SettingsPages` avatar slot) gets
  "Fotoğraf yükle / Değiştir / Kaldır" with a crop preview, loading, success
  and error states, and keyboard-operable crop (UI-001).
- ADMIN: `Kullanıcı detayı` (F11) gets "Fotoğrafı kaldır" only.
- Display: existing `UserAvatar` consumers pass `src` when `avatarVersion` is
  set; `alt` stays the user's name; initials while loading or on error. Staff
  directory/profile (R26/R27) may show it — screen spec required per UI-009.
- Turkish copy; no "online" or presence indication (DESIGN.md).

## 6. Owner decisions needed

| ID | Question | Recommendation |
| --- | --- | --- |
| D1 | Open this narrow exception to "no upload in pilot core"? | Yes, avatar only, recorded as a new `DECISIONS.md` entry. |
| D2 | Storage: PostgreSQL `BYTEA`, local VPS disk, or R2? | PostgreSQL (backup coverage, transactions, no new infra). |
| D3 | Visibility: whole organization, or same as profile visibility? | Whole organization (needed for messaging/assignment). |
| D4 | Who uploads: self only, self + ADMIN, or ADMIN only? | Self uploads; ADMIN may remove. |
| D5 | On offboarding: delete or keep for history? | Delete (data minimisation, KVKK). |
| D6 | Consent text needed (KVKK aydınlatma)? | Owner/legal to confirm; UI shows a short notice before first upload. |

## 7. Proposed slices (each needs its own authorization)

1. **A — Contract and decision** (this document + `DECISIONS.md` entry, docs only).
2. **B — Backend:** migration `user_avatars`, header validator with unit
   tests (valid/oversized/wrong magic/EXIF/wrong dimensions), PUT/DELETE/GET,
   audit, role/organization tests, idempotency tests, DTO `avatarVersion`.
3. **C — Web:** settings upload/crop/remove, `UserAvatar` `src` wiring,
   ADMIN remove on F11, UI-003 rendered evidence (390/1440, 200% text,
   keyboard).
4. **D — Backup/restore check:** confirm avatars survive the restore
   acceptance path; offboarding removal.

Production stays HOLD until the normal deployment gates.
