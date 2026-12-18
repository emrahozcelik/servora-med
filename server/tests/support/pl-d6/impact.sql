-- Test-only projection of the draft. External records have no application table.
WITH source AS (
  SELECT id, created_at, NULL::text AS bucket FROM messages
  UNION ALL SELECT id, created_at, NULL FROM staff_confidential_notes
  UNION ALL SELECT id, created_at, NULL FROM audit_events WHERE event_type IN ('USER_CREATED','USER_OFFBOARDED')
  UNION ALL SELECT id, created_at, NULL FROM processed_actions
  UNION ALL SELECT entity_id, created_at, NULL FROM realtime_events
  UNION ALL SELECT id, created_at, retention_class FROM backup_runs WHERE status = 'SUCCESS'
), ranked AS (
  SELECT f.*, coalesce(s.created_at, f.t) AS started, s.id IS NOT NULL AS native, s.bucket,
         row_number() OVER (PARTITION BY s.bucket ORDER BY s.created_at DESC, f.n) AS position
    FROM fixture f LEFT JOIN source s USING (id)
), timing AS (
  SELECT *, CASE k
    WHEN 'S1' THEN interval '2 years'
    WHEN 'S2' THEN interval '1 year'
    WHEN 'S3' THEN interval '1 year'
    WHEN 'S3-proof' THEN interval '3 years'
    WHEN 'S7' THEN interval '3 years'
    WHEN 'S4-retry' THEN interval '24 hours'
    WHEN 'S4-event' THEN interval '7 days'
    WHEN 'S4-security' THEN interval '90 days'
    WHEN 'S4-error' THEN interval '30 days'
    WHEN 'S5' THEN interval '30 days'
    WHEN 'S6-manual' THEN interval '30 days'
    WHEN 'S6-pre' THEN interval '30 days'
  END AS duration FROM ranked
)
SELECT id, n::int, k, native, CASE
  WHEN until_at > $1::timestamptz THEN 'Korumalı'
  WHEN cls = 'unknown' OR dep = 'unknown' THEN 'İncele'
  WHEN cls = 'trade' AND date_trunc('year', coalesce(doc, started)) + interval '11 years' > $1 THEN 'Korumalı'
  WHEN dep IN ('locked', 'recoverable') THEN 'Korumalı'
  WHEN k='S3' AND EXISTS (
    SELECT 1 FROM audit_events a WHERE a.id=timing.id AND
      ((a.event_type='USER_OFFBOARDED' AND a.metadata ?& ARRAY['addressDigest','alias','addressReservationVersion'])
       OR (a.event_type='USER_CREATED' AND a.metadata ? 'reassignEmailFromUserId'))
  ) THEN 'Korumalı'
  WHEN position <= CASE bucket WHEN 'DAILY' THEN 7 WHEN 'WEEKLY' THEN 4 WHEN 'MONTHLY' THEN 6 ELSE 0 END THEN 'Sakla'
  WHEN started + duration > $1 THEN 'Sakla'
  WHEN k = 'S5' THEN 'Teyit iste'
  WHEN k IN ('S3','S4-retry') THEN 'Alan ayıkla'
  WHEN k IN ('S7','S3-proof') THEN 'İncele'
  WHEN duration IS NOT NULL OR bucket IN ('DAILY','WEEKLY','MONTHLY') THEN 'Aday'
  ELSE 'İncele'
END AS decision
FROM timing ORDER BY n
