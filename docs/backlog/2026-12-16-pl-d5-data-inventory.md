# PL-D5 · Staff offboarding data inventory

Scope: schema through 087, application-owned records and downstream copies. This is a schema review. No production records were inspected. Cleanup requires a separate change. The historical user ID remains linkable.

| Location | Current data or exposure | Required handling in the lifecycle change |
| --- | --- | --- |
| users | Name, email, password hash, last login, role, activity and credential flags | Preserve ID, organization, inactive state and non-reactivation. Substitute a non-identifying label and unusable credential, clear optional personal fields. Resolve email reservation first. |
| staff_profiles | Phone, region, title, reporting relationship | Clear personal fields. Preserve keys required by historical reports. |
| user_avatars | Encoded image, hash and media attributes | Already deleted inside the offboarding transaction. Retain the locked active-target check for both self and delegated PUT. |
| sessions, web_push_subscriptions, web_push_deliveries | Token hashes, device endpoints, keys and delivery history | Sessions are revoked at exit. Verify device unlinking, remove reusable secrets and prevent pending sends. Keep only necessary delivery status. |
| audit_events, job_card_activity_logs, messaging_activity_logs, calendar_event_activity_logs | Actor and subject IDs, old and new values, including potential names, email and avatar hashes | Preserve event identity and chronology. Classify payload fields before redaction. Any retention exception needs a documented owner, purpose, access boundary and expiry. |
| processed_actions, job_card_lifecycle_intents, realtime_events, in_app_notifications | Replay responses, payloads and derived display text | Inspect serialized snapshots, expire personal copies and replay only sanitized results. Rebuild search results and invalidate cached notifications. |
| job_cards, job_card_assignment_history, job_card_accountability_facts, weekly_reports, weekly_report_submissions, calendar_events | Historical assignment, execution, approval, authorship and schedule references | Preserve foreign keys and totals. Resolve names through the retained ID. Reassign only open responsibilities according to the existing plan. |
| messages, staff_confidential_notes, job_card_notes, meeting submissions, calendar descriptions, job_action_locations | Free text, attachments or references, coordinates and operational evidence | Review separately with restricted access. Do not erase work evidence by matching names. Record exceptions and review dates for necessary content. |
| Search, reports, exported files, clients and logs | Derived labels, email, downloaded reports, browser state and external copies | Rebuild derived views, invalidate server caches, document distribution and notify custodians for deletion or reissue. Remote erasure of downloaded copies cannot be guaranteed. |
| Backup archives and restore environments | Point-in-time copies of all rows | Restrict access and apply approved expiry. Before reopening a restore, replay the cleanup ledger held outside the restored snapshot, revoke credentials and devices again, and verify historical totals. |

## Release gates

- Migration 001 reserves lower(email) globally. U3-A disallows reuse. Before replacing readable addresses, design a durable normalized reservation with collision, key rotation and restore tests. Enforce it across every creation and email-change path, including concurrent requests. A placeholder address alone would release the original.
- Use organization and immutable user ID for cleanup and replay. Verify rollback on failed transfers, replay without duplicate audit, concurrent photo writes in both lock orders, stale sessions, historical IDs and report totals. Verify a restore from before the exit.
- Pending decisions include retention periods, authorized exceptions, archive owners and handling of pre-existing inactive accounts. No batch job, production cleanup or retention exception is authorized here.

Sources: [roadmap](2026-12-16-people-login-avatar-roadmap.md), [U3-A](../../DECISIONS.md), [offboarding transaction](../../server/src/modules/people/offboarding.ts), [schema](../../server/src/db/migrations/).
