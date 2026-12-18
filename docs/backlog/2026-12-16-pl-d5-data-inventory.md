# PL-D5 · Staff offboarding data inventory

Scope: schema through 087, application-owned records and downstream copies. This is a schema review. No production records were inspected. Cleanup requires a separate change. The historical user ID remains linkable.

| Location | Current data or exposure | Required handling in the lifecycle change |
| --- | --- | --- |
| users | Name, email, password hash, last login, role, activity and credential flags | Preserve ID, organization, inactive state and non-reactivation. Substitute a non-identifying label and unusable credential, clear optional personal fields. Release only after committed cleanup under PL-D5.3. |
| staff_profiles | Phone, region, title, reporting relationship | Clear personal fields. Preserve keys required by historical reports. |
| user_avatars | Encoded image, hash and media attributes | Already deleted inside the offboarding transaction. Retain the locked active-target check for both self and delegated PUT. |
| sessions, web_push_subscriptions, web_push_deliveries | Token hashes, device endpoints, keys and delivery history | Sessions are revoked at exit. Verify device unlinking, remove reusable secrets and prevent pending sends. Keep only necessary delivery status. |
| audit_events, job_card_activity_logs, messaging_activity_logs, calendar_event_activity_logs | Actor and subject IDs, old and new values, including potential names, email and avatar hashes | Preserve event identity and chronology. Classify payload fields before redaction. Any retention exception needs a documented owner, purpose, access boundary and expiry. |
| processed_actions, job_card_lifecycle_intents, realtime_events, in_app_notifications | Replay responses, payloads and derived display text | Inspect serialized snapshots, expire personal copies and replay only sanitized results. Rebuild search results and invalidate cached notifications. |
| job_cards, job_card_assignment_history, job_card_accountability_facts, weekly_reports, weekly_report_submissions, calendar_events | Historical assignment, execution, approval, authorship and schedule references | Preserve foreign keys and totals. Display the stable departure code by organization and retained ID. Reassign only open responsibilities according to the existing plan. |
| messages, staff_confidential_notes, job_card_notes, meeting submissions, calendar descriptions, job_action_locations | Free text, attachments or references, coordinates and operational evidence | Review separately with restricted access. Do not erase work evidence by matching names. Record exceptions and review dates for necessary content. |
| Search, reports, exported files, clients and logs | Derived labels, email, downloaded reports, browser state and external copies | Rebuild derived views, invalidate server caches, document distribution and notify custodians for deletion or reissue. Remote erasure of downloaded copies cannot be guaranteed. |
| Backup archives and restore environments | Point-in-time copies of all rows | Restrict access and apply approved expiry. Before reopening a restore, replay the cleanup ledger held outside the restored snapshot, revoke credentials and devices again, and verify historical totals. |

## Retention matrix · 2026-12-17

[PL-D6 proposed periods](2026-12-18-pl-d6-retention.md) await institutional and legal review. The pending entries below remain open.

The migration directory at `ac092bf1` matches #728 (`4740d4a7`). The last
migration is `087_eng_meeting_history.sql`. Include meeting submissions and
resolutions in history checks. The later application changes add session
management (#729) and a browser-only remembered email (#731).
The table describes the approved target. It does not assert deployed cleanup.

“Owner” means the ADMIN expressly designated by the institution for retention and exceptions. No one has archive access under PL-D6. The restricted mapping row below describes a conditional future exception.
“Pending” requires a confirmed period from that owner. It grants no indefinite
retention or archive access. The operator is responsible for backup and
restore. The initiating ADMIN must already have offboarding authority.

| Data | Purpose | Reason to retain | Access | Responsible | Term | Starts at | End action | Verification |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Organization, user ID, departure code | Attribute work | Historical continuity | Existing role scope | Owner | Permanent linkage | Exit | Keep inactive and coded | Compare IDs and reject reactivation |
| Name, readable email, phone, title, region, reporting link, last login | Active directory | Active work only | Existing directory permissions | ADMIN | Until exit | Account creation | Clear personal fields and show code | Check lists, detail, search and joins |
| Restricted name mapping, if justified | Resolve a specific exception | Documented reason required | Separately authorized ADMIN only | Owner | Pending, disabled by default | Approved archive entry | Remove link and deny reads on expiry or loss of purpose | Test denial and audit without name |
| Photo, hash, media attributes | Identify active staff | Active profile only | Authenticated same organization | ADMIN | Until exit or removal | Upload | Delete in transaction | Warm URL and both upload lock orders |
| Password and reset material | Authenticate account | Active access only | Authentication service | ADMIN | Until exit or replacement | Issue | Disable and invalidate | Old credentials and reset links fail |
| Sessions | Authorize requests | Valid session only | Session service | ADMIN | Until expiry, revocation or exit | Login | Revoke access and clear reusable secrets | Reject both standard and seven-day sessions |
| Push endpoints, keys and queued deliveries | Reach active device | Current subscription only | Push service | ADMIN | Until unlink or exit | Registration | Unlink and cancel pending sends | No stale worker delivery or rebind |
| Jobs, assignment, execution, approvals, sales and deliveries | Operational trace | Work history | Existing business roles | Owner | Permanent work links | Work event | Preserve references and totals | Compare IDs, dates and quantities |
| Meetings, customer notes, calendar and evidence | Preserve customer history | Operational evidence | Existing business roles | Owner | Preserve work history | Capture | Keep evidence, review free text individually | Compare submissions, resolutions and notes |
| Weekly reports and performance facts | Reproduce results | Historical reporting | Existing report roles | Owner | Preserve history | Reporting period | Keep facts and display code | Compare per-period totals and IDs |
| Work messages | Conversation continuity | Messaging policy | Authorized participants | Owner | Pending | Send | Apply approved expiry without transferring access | Check participant history and new account isolation |
| Confidential manager notes | Restricted follow-up | Documented time-limited need | Existing confidential-note permissions only | Owner | Pending | Note creation | Remove on expiry | Deny unauthorized and expired reads |
| Action locations | Verify field action | Current verification need | Existing authorized roles | Owner | Until need ends | Capture | Delete coordinates | Inspect location data and copies |
| Notifications and derived labels | Notify active recipients | Actionable event only | Recipient | Owner | Until purpose ends | Event | Clear unnecessary rows and stale text | Check inbox, queues and links |
| Audit and activity events | Accountability | Event identity and chronology | Authorized audit readers | Owner | Pending for payloads | Event | Preserve IDs and dates, redact unnecessary personal fields | Compare event counts and inspect old/new values |
| Replay responses, intents, realtime events, logs | Consistent retries and diagnostics | Retry or investigation window | Service and authorized operators | Owner | Pending | Request or event | Sanitize snapshots on exit, expire by policy | Repeat requests, inspect payloads and logs |
| Search, caches and generated exports | Deliver authorized views | Current display only | Existing readers | Owner | Until invalidation | Generation | Rebuild, invalidate and reissue | Check old searches, downloads and derived labels |
| Downloaded copies | Distributed reports | Documented recipient need | Authorized custodians | Owner | Pending | Download | Notify custodians to delete or replace | Record acknowledgement, no remote guarantee |
| Browser email preference | Optional sign-in preview | Explicit device choice | Local browser profile | Device user | Until PL-D4 clearing event | Successful opt-in | Clear locally, no remote guarantee | Verify logout, switch, removal and password change |
| Backup snapshots | Disaster recovery | Approved recovery window | System operator | Operator | Pending | Backup creation | Expire safely and restrict restores | Restore a pre-exit copy in isolation |
| External cleanup and reassignment records | Prevent resurrection | Cover recoverable snapshots | Restore process and authorized operator | Operator | Pending, cover every restorable copy | Committed change | Retire only after dependent copies expire | Replay by organization and immutable ID |

## Controlled allocation scope

A new Staff departure replaces the login address with a random alias under
`staff.invalid` in the exit transaction. It removes the name and email keys
from that user's creation audit payload. A per-user SHA-256 digest of the
immutable UUID bytes and lowercased UTF-8 address preserves the reservation
in `USER_OFFBOARDED`. This digest is linkable and susceptible to guessing.
Restrict access as for personal data.

Ordinary creation and personnel imports check reservations across organizations.
The unique index still protects actual addresses. A direct database write
bypasses application checks. Only a same-organization ADMIN can consume the
recorded version and digest once through explicit creation. The creation
event links the two IDs. Earlier departures without a digest remain ineligible.

The [BR7 drill](../operations/backup-recovery/br7-restore-cli.md) checks a
pre-exit dump against separately captured state. A second local drill uses
a synchronous physical standby and separate pins for the encrypted archive.
Release still requires verified coverage through the last committed write,
independent storage, key custody and monitoring on the actual deployment. Historical copies,
free text, browser storage and earlier inactive accounts remain separate gates.

## PL-D5.5 local impact report

Run `npm run --silent people:inactive-impact` from `server` with an explicit
`TEST_DATABASE_URL` for an isolated loopback fixture. The command accepts no
arguments, refuses URL options and shared or protected database names, and
has no application database fallback. It uses a read-only, repeatable-read
transaction ending in rollback. No cleanup command or release is enabled.

The JSON output aggregates all fixture organizations. It contains counts only.
`legacyStaff` covers inactive STAFF with an ordinary address and no alias or
digest marker. The report keeps malformed synthetic reservations separate
as `unverifiedReservation`. Review all exceptions before planning cleanup.
A missing departure event can reflect a legacy deactivation. A linked record
can contribute to several categories but is counted once in each category.
Counts of creation payloads are limited to known name or email keys. Message
and note counts indicate links without inspecting content. Files, backups,
browser storage and unstructured personal data need separate review.

The projection drops the readable address in memory inside the SQL query and
tests the regular creation/import matcher against a simulated reservation.
`heldForReview` counts inconsistent legacy claims whose readable addresses
must remain in place. `retained` counts only proven projected reservations. `previouslyAllocated` counts
existing marked departures with a matching allocation event, holder and version
separately. It does not approve any legacy release. A nonzero number of changed
identity pairs, released addresses or changes in productive completions
prevents output. Compare REPORT-002 buckets by organization, assignee,
local approval date and work type. Summing absolute differences keeps
opposing changes visible. This projection does not execute a
cleanup or certify every downstream report. Production access and one-time
cleanup require separate decisions.

## Acceptance gates

1. **Address allocation.** Migration 001 still enforces global `lower(email)`
   uniqueness. Apply the same normalized rule to creation and email changes.
   The dated U3-A amendment permits ADMIN reassignment after committed exit.
   Race concurrent claims for one winner. Failed transfer allows zero claims.
   Exercise both account creation and address changes. Require explicit
   authorization for ADMIN allocation and an audit identifying the actor,
   organization and immutable old and new IDs. Reject ordinary writes that
   bypass allocation, unauthorized actors and cross-organization claims.
   Verify one winner across both paths with case variants of the address.
   A returning person gets a fresh ID and no old permissions or communications.
2. **New departures.** On isolated PostgreSQL 17 with synthetic records, test
   successful transfer of open responsibilities only, rollback, idempotent
   retry with one audit event, pending push cancellation, stale credentials,
   self and ADMIN photo writes in both lock orders and cross-organization denial.
   No additional deletion action is necessary.
3. **History and privacy.** Compare assignment, execution, approval and audit
   IDs, dates, counts and report totals before and after. Require zero drift.
   Inspect every copy above. A name match alone never warrants erasing evidence.
   Test code-only visibility for MANAGER and ordinary ADMIN, separately granted
   ADMIN access, expiry and loss of justification. Record who accessed the
   archive, when and why without copying the archived identity. Linked data is
   not fully anonymous.
4. **Restore.** Before reopening an isolated pre-exit restore, replay external
   cleanup and reassignment records by organization and immutable ID. Keep the
   old account disabled, remove expired mappings and invalidate sessions and
   devices. Preserve the new holder of the same address. Compare historical
   IDs and totals. Inject a crash immediately after commit and before external
   publication for both exit and reassignment. Prove durable capture in the
   transaction and verify continuous coverage against an independent commit
   checkpoint. A missing event, missing new holder, unknown checkpoint or
   failed reconciliation must block reopening, even if replay reports success.
5. **Earlier inactive STAFF.** Deliver a separate read-only dry run with counts
   by residual data type, linked records, exceptions and expected changes to
   report totals. Exclude identifiers and free text. Require zero expected
   change to work totals. Count retained reservations and explicitly approved
   releases separately. Cleanup alone must release zero previously inactive
   addresses. After removing readable email, prove a normalized reservation
   still blocks creation and changes until a separate authorized ADMIN release.
   Test retries and rollback without exposing addresses in the report.
   Review results before requesting separate approval
   for a one-time cleanup. No production query or mutation is authorized.

**Institutional inputs still needed.** Confirm pending periods and start events,
document any exception grounds and name the responsible people. Do not enable
the archive without a valid reason and a finite approved term.

Sources: [roadmap](2026-12-16-people-login-avatar-roadmap.md), [U3-A](../../DECISIONS.md), [offboarding transaction](../../server/src/modules/people/offboarding.ts), [schema](../../server/src/db/migrations/).
