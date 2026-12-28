# 09a — C2 depolama ölçüm betiği

Betiği `gen.mjs` olarak kaydedin ve yalnız migration başına getirilmiş izole
PostgreSQL 17 test veritabanında, aynı `psql` oturumunda çalıştırın. Geçici
tablolar gerçek migration şemasının sütun, CHECK ve indekslerini kopyalar.
`LIKE … INCLUDING ALL` yabancı anahtarları kopyalamaz. Oturum kapanınca
geçici tablolar otomatik silinir; kalıcı tabloya veya migration'a yazılmaz.
Aktif kuyruk yüklemleri derlenmiş repository'den alınır.

```sh
node gen.mjs <serverDir> 1200 50 4 14 normal_1200 > measure.sql
psql "$TEST_DATABASE_URL" -X -q -f measure.sql
```

Diğer koşular: `12000 50 4 14 normal_12000` ve `12000 5 8 36 heavy_12000`.
Sonuçlar: [09](09-c2-storage-comparison.md).

```js
// Generates a read-model comparison using session-local synthetic fixtures.
// Usage: node gen.mjs <serverDir> <jobs> <pendingPerMille> <histOffers> <histActs> <label>
import { pathToFileURL } from 'node:url';
const [serverDir, jobsArg, pendingArg, histOffersArg, histActsArg, label] = process.argv.slice(2);
const r = await import(pathToFileURL(`${serverDir}/dist/modules/job-cards/repository.js`).href);
const N = Number(jobsArg), PEND = Number(pendingArg), HO = Number(histOffersArg), HA = Number(histActsArg);
if (![N, PEND, HO, HA].every(Number.isSafeInteger)
    || N < 40 || PEND < 1 || PEND > 900 || HO < 3 || HA < 0
    || !/^[a-z0-9_]+$/.test(label ?? '')) throw new Error('Invalid measurement arguments');
const ORG = '00000000-0000-4000-8000-000000000001';
const own = { job: 'j', latest: 'latest', requestTime: '$2::timestamptz' };
const UUID = "'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'";

const cols = (extra) => `o.id, o.assignee_user_id, o.state, o.urgent_reason, o.acceptance_due_at, o.opened_at, o.opened_reason, o.close_reason${extra}`;
const candidates = (extra) => `
  SELECT j.id, j.organization_id, j.assigned_to, latest.id AS offer_id,
         latest.opened_at AS offer_opened_at, latest.acceptance_due_at AS due_at${extra ? ', latest.recovery_context AS recovery' : ''}
    FROM job_cards j
    JOIN ${r.latestAssignmentOfferLateralSql({ job: 'j', latest: 'latest', columns: cols(extra ? ', o.recovery_context' : '') })} ON TRUE
    LEFT JOIN job_card_change_requests cr
      ON cr.organization_id = j.organization_id AND cr.job_card_id = j.id
     AND ${r.openChangeRequestStateSql('cr')}
   WHERE j.organization_id = $1::uuid AND j.status = 'NEW'
     AND j.type IN ('PRODUCT_DELIVERY', 'SALES_MEETING')
     AND latest.state = 'OPEN' AND latest.urgent_reason IS NULL
     AND latest.opened_reason IN ('REASSIGN','RESCHEDULE','REOFFER')
     AND isfinite(latest.acceptance_due_at) AND latest.acceptance_due_at > $2::timestamptz
     AND latest.assignee_user_id = j.assigned_to
     AND NOT (COALESCE(${r.assignmentOfferNeedsActionSql(own)}, FALSE)
              OR (${r.unacceptedPastStartSql(own)})
              OR cr.id IS NOT NULL)`;

const uuid = (expr) => `CASE WHEN lower(${expr}) ~ ${UUID} THEN (${expr})::uuid END`;
const openedActivity = (org, job, offer) => `
  SELECT count(*) AS n, (array_agg(a.metadata->'recovery'))[1] AS recovery
    FROM job_card_activity_logs a
   WHERE a.organization_id = ${org} AND a.job_card_id = ${job}
     AND a.event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
     AND a.metadata->>'offerId' = ${offer}::text`;

// Guard shape-dependent JSON operations before evaluation. A NULL result
// for a required property is invalid, including a missing resolution key.
const valid = (c, storage) => {
  const proof = storage === 'column'
    ? "po.recovery_context->'v' = '1'::jsonb AND po.recovery_context->'sources'"
    : "prior.n = 1 AND prior.recovery->'v' = '1'::jsonb AND prior.recovery->'sources'";
  return `
    CASE WHEN jsonb_typeof(${c}.recovery) = 'object'
      AND ${c}.recovery->'v' = '1'::jsonb
      AND ${c}.recovery - ARRAY['v','sources','continuesOfferId'] = '{}'::jsonb
      AND jsonb_typeof(${c}.recovery->'sources') = 'array'
    THEN jsonb_array_length(${c}.recovery->'sources') BETWEEN 1 AND 2
      AND (SELECT count(DISTINCT s->>'kind') = count(*)
             FROM jsonb_array_elements(${c}.recovery->'sources') s)
      AND NOT (${c}.recovery->'sources' @> '[{"kind":"OFFER"},{"kind":"UNACCEPTED_PAST_START"}]')
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(${c}.recovery->'sources') s
         WHERE (CASE s->>'kind'
           WHEN 'OFFER' THEN s - ARRAY['kind','id','state'] = '{}'::jsonb AND s->>'state' IN ('DECLINED','RELEASED','EXPIRED','WITHDRAWN_PLANNED_WINDOW_PASSED','OPEN_URGENT')
             AND EXISTS (SELECT 1 FROM job_card_assignment_offers so
                          WHERE so.organization_id = ${c}.organization_id AND so.job_card_id = ${c}.id
                            AND so.id = ${uuid("s->>'id'")} AND so.id <> ${c}.offer_id
                            AND so.opened_at < ${c}.offer_opened_at)
           WHEN 'CHANGE_REQUEST' THEN s - ARRAY['kind','id','resolution'] = '{}'::jsonb AND (s->'resolution' = 'null'::jsonb OR s->>'resolution' IN ('RESCHEDULED','CORRECTED'))
             AND EXISTS (SELECT 1 FROM job_card_change_requests sr
                          WHERE sr.organization_id = ${c}.organization_id AND sr.job_card_id = ${c}.id
                            AND sr.id = ${uuid("s->>'id'")} AND sr.requested_at <= ${c}.offer_opened_at)
           WHEN 'UNACCEPTED_PAST_START' THEN s = '{"kind":"UNACCEPTED_PAST_START"}'::jsonb
           ELSE FALSE END) IS NOT TRUE)
      AND NOT (${c}.recovery->'sources' = '[{"kind":"UNACCEPTED_PAST_START"}]'::jsonb)
      AND (NOT (${c}.recovery ? 'continuesOfferId') OR EXISTS (
        SELECT 1 FROM job_card_assignment_offers po
          ${storage === 'activity' ? `CROSS JOIN LATERAL (${openedActivity('po.organization_id', 'po.job_card_id', 'po.id')}) prior` : ''}
         WHERE po.organization_id = ${c}.organization_id AND po.job_card_id = ${c}.id
           AND po.id = ${uuid(`${c}.recovery->>'continuesOfferId'`)}
           AND po.opened_at < ${c}.offer_opened_at
           AND po.state = 'WITHDRAWN' AND po.close_reason IN ('REASSIGNED','RESCHEDULED')
           AND ${proof} = ${c}.recovery->'sources'))
    ELSE FALSE END`;
};

const page = (from) => `
  SELECT (SELECT count(*) FROM ${from})::int AS total,
         (SELECT min(CASE WHEN date_trunc('milliseconds', due_at) = due_at THEN due_at
                          ELSE date_trunc('milliseconds', due_at) + interval '1 millisecond' END)
            FROM ${from}) AS next_refresh,
         (SELECT array_agg(id ORDER BY due_at, offer_opened_at, id) FROM
           (SELECT * FROM ${from}
             WHERE $3::timestamptz IS NULL OR
               (due_at, offer_opened_at, id) > ($3::timestamptz, $4::timestamptz, $5::uuid)
             ORDER BY due_at, offer_opened_at, id LIMIT 25) p) AS page`;

const activityCtes = `
  WITH cand AS MATERIALIZED (${candidates(false)}),
  ev AS MATERIALIZED (
    SELECT c.*, e.n, e.recovery FROM cand c
    CROSS JOIN LATERAL (${openedActivity('c.organization_id', 'c.id', 'c.offer_id')}) e),
  ok AS MATERIALIZED (SELECT * FROM ev WHERE ev.n = 1 AND ${valid('ev', 'activity')})`;
const columnCtes = `
  WITH cand AS MATERIALIZED (${candidates(true)}),
  ok AS MATERIALIZED (SELECT * FROM cand WHERE ${valid('cand', 'column')})`;

const seed = `
\\set ON_ERROR_STOP on
SET search_path = pg_temp, public;
CREATE TEMP TABLE evaluation_clock AS SELECT now() AS at;
CREATE TEMP TABLE job_cards (LIKE public.job_cards INCLUDING ALL);
CREATE TEMP TABLE job_card_assignment_offers (LIKE public.job_card_assignment_offers INCLUDING ALL);
ALTER TABLE job_card_assignment_offers ADD COLUMN recovery_context jsonb;
CREATE TEMP TABLE job_card_activity_logs (LIKE public.job_card_activity_logs INCLUDING ALL);
CREATE TEMP TABLE job_card_change_requests (LIKE public.job_card_change_requests INCLUDING ALL);
CREATE TEMP TABLE plan AS
SELECT g,
       CASE WHEN g <= 16 THEN 'P' || (g - 1)
            WHEN g % 1000 < ${PEND} THEN 'P' || (g % 8)
            WHEN g % 1000 < ${PEND} + 50 THEN 'A' ELSE 'H' END AS cls,
       md5('j' || g)::uuid AS job_id,
       ('00000000-0000-4000-8001-' || lpad(((g % 30) + 1)::text, 12, '0'))::uuid AS assignee,
       '00000000-0000-4000-8001-000000000000'::uuid AS manager,
       timestamptz '2026-06-01' + g * interval '7 minutes' AS base
  FROM generate_series(1, ${N}) g;
INSERT INTO job_cards (id, organization_id, type, status, title, assigned_to, created_by,
                       scheduled_at, scheduled_ends_at, cancelled_at, cancelled_by, cancel_reason)
SELECT job_id, '${ORG}', 'PRODUCT_DELIVERY', CASE WHEN cls = 'H' THEN 'CANCELLED' ELSE 'NEW' END,
       'job ' || g, assignee, manager,
       CASE WHEN cls = 'H' THEN base ELSE now() + interval '3 days' END,
       CASE WHEN cls = 'H' THEN base ELSE now() + interval '3 days' END + interval '1 hour',
       CASE WHEN cls = 'H' THEN base + interval '1 day' END,
       CASE WHEN cls = 'H' THEN manager END,
       CASE WHEN cls = 'H' THEN 'measure' END
  FROM plan;
CREATE TEMP TABLE offer_plan AS
SELECT p.*, i, CASE WHEN cls = 'H' THEN ${HO} WHEN cls IN ('P1','P8') THEN 3 ELSE 2 END AS k,
       md5('o' || g || '-' || i)::uuid AS offer_id,
       md5('o' || g || '-' || (i - 1))::uuid AS prev_id,
       p.base + i * interval '1 minute' AS opened_at
  FROM plan p
  CROSS JOIN LATERAL generate_series(1, CASE WHEN p.cls = 'H' THEN ${HO} WHEN p.cls IN ('P1','P8') THEN 3 ELSE 2 END) i;
ALTER TABLE offer_plan ADD COLUMN recovery jsonb;
UPDATE offer_plan SET recovery = jsonb_build_object('v', 1, 'sources', jsonb_build_array(
         jsonb_build_object('kind', 'OFFER', 'id', CASE WHEN cls = 'P0' THEN md5('o2-1')::uuid ELSE prev_id END, 'state', 'DECLINED')))
 WHERE i > 1 AND (cls IN ('P0','P1','P2','P3','P4','P5','P6','P8','P9','P10','P11','P12','P13','P14','P15')
                  OR (cls = 'H' AND i % 2 = 0));
UPDATE offer_plan SET recovery = jsonb_set(recovery, '{sources,0,id}', to_jsonb(md5('o' || g || '-1')::uuid))
 WHERE cls = 'P1' AND i = 3;
UPDATE offer_plan SET recovery = recovery || jsonb_build_object('continuesOfferId', prev_id)
 WHERE cls IN ('P1','P8') AND i = 3;
UPDATE offer_plan SET recovery = CASE cls
  WHEN 'P9' THEN jsonb_build_object('v', 1, 'sources', '[]'::jsonb)
  WHEN 'P10' THEN jsonb_set(recovery, '{sources,0,id}', '"bad-uuid"')
  WHEN 'P11' THEN jsonb_set(recovery, '{v}', '2')
  WHEN 'P12' THEN jsonb_build_object('v', 1, 'sources', jsonb_build_array(jsonb_build_object('kind', 'CHANGE_REQUEST', 'id', md5('cr' || g))))
  WHEN 'P13' THEN jsonb_set(recovery, '{sources,0,id}', to_jsonb(md5('other-tenant-offer')::uuid))
  WHEN 'P14' THEN jsonb_build_object('v', 1, 'sources', jsonb_build_array(jsonb_build_object('kind', 'UNACCEPTED_PAST_START')))
  WHEN 'P15' THEN jsonb_build_object('v', 1, 'sources', jsonb_build_array(
      jsonb_build_object('kind', 'CHANGE_REQUEST', 'id', md5('cr' || g)::uuid, 'resolution', NULL)))
  END WHERE cls IN ('P9','P10','P11','P12','P13','P14','P15') AND i = k;
INSERT INTO job_card_assignment_offers (id, organization_id, job_card_id, assignee_user_id, opened_at,
  opened_reason, opened_by, acceptance_due_at, state, closed_at, closed_by, close_reason, close_text,
  recorded_at, recovery_context)
SELECT offer_id, '${ORG}', job_id, assignee, opened_at,
       CASE WHEN i = 1 THEN 'CREATE' ELSE 'REASSIGN' END, manager,
       CASE WHEN i = k AND cls LIKE 'P%' THEN now() + interval '2 days' ELSE opened_at + interval '1 day' END,
       CASE WHEN i < k AND cls = 'H' THEN 'WITHDRAWN'
            WHEN i = k AND cls = 'H' THEN 'ACCEPTED'
            WHEN i = 2 AND cls IN ('P1','P8') THEN 'WITHDRAWN'
            WHEN i = k AND cls LIKE 'P%' THEN 'OPEN'
            ELSE 'DECLINED' END,
       CASE WHEN i = k AND cls LIKE 'P%' THEN NULL ELSE opened_at + interval '30 seconds' END,
       CASE WHEN i = k AND cls LIKE 'P%' THEN NULL WHEN i < k AND cls = 'H' OR i = 2 AND cls IN ('P1','P8') THEN manager ELSE assignee END,
       CASE WHEN i < k AND cls = 'H' OR i = 2 AND cls IN ('P1','P8') THEN 'REASSIGNED'
            WHEN (i = k AND cls LIKE 'P%') OR (i = k AND cls = 'H') THEN NULL
            ELSE 'SCHEDULE_CONFLICT' END,
       CASE WHEN cls <> 'H' AND NOT (i = k AND cls LIKE 'P%') AND NOT (i = 2 AND cls IN ('P1','P8')) THEN 'measure' END,
       opened_at, recovery
  FROM offer_plan;
INSERT INTO job_card_assignment_offers (id, organization_id, job_card_id, assignee_user_id, opened_at,
  opened_reason, opened_by, acceptance_due_at, state, closed_at, closed_by, close_reason, close_text,
  recorded_at)
SELECT md5('other-tenant-offer')::uuid, '00000000-0000-4000-8000-000000000002', job_id, assignee, base,
       'CREATE', manager, base + interval '1 day', 'DECLINED', base + interval '30 minutes',
       assignee, 'SCHEDULE_CONFLICT', 'measure', base
  FROM plan WHERE cls = 'P13';
INSERT INTO job_card_activity_logs (organization_id, job_card_id, actor_id, event_type, metadata, created_at)
SELECT '${ORG}'::uuid, job_id, manager, 'JOB_ASSIGNMENT_OFFER_OPENED',
       jsonb_build_object('offerId', offer_id, 'openedReason', CASE WHEN i = 1 THEN 'CREATE' ELSE 'REASSIGN' END,
         'acceptanceDueAt', opened_at + interval '1 day')
       || CASE WHEN recovery IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('recovery', recovery) END, opened_at
  FROM offer_plan
UNION ALL
SELECT '${ORG}'::uuid, job_id, manager, 'JOB_ASSIGNMENT_OFFER_OPENED',
       jsonb_build_object('offerId', offer_id, 'recovery', recovery), opened_at
  FROM offer_plan WHERE cls = 'P6' AND i = k
UNION ALL
SELECT '${ORG}'::uuid, p.job_id, p.manager, 'JOB_FIELDS_UPDATED', '{}'::jsonb, p.base + a * interval '1 second'
  FROM plan p CROSS JOIN LATERAL generate_series(1, CASE WHEN p.cls = 'H' THEN ${HA} ELSE 4 END) a;
INSERT INTO job_card_change_requests (organization_id, job_card_id, requested_by, requested_at,
  job_status_at_request, reason_code, reason_text, client_action_id, state, id, resolved_at, resolved_by, resolution, resolution_note)
SELECT '${ORG}'::uuid, job_id, assignee, base, 'NEW', 'OTHER', 'measure', md5('cr' || g),
       CASE WHEN cls = 'P5' THEN 'OPEN' ELSE 'CLOSED' END, md5('cr' || g)::uuid,
       CASE WHEN cls <> 'P5' THEN now() END, CASE WHEN cls <> 'P5' THEN manager END,
       CASE WHEN cls <> 'P5' THEN 'ACKNOWLEDGED_ONLY' END,
       CASE WHEN cls <> 'P5' THEN 'measure' END
  FROM plan WHERE cls IN ('P5','P12','P15');
VACUUM ANALYZE job_cards, job_card_assignment_offers, job_card_activity_logs, job_card_change_requests;
SELECT current_setting('server_version') AS postgres_version, '${label}' AS scenario,
       (SELECT count(*) FROM job_cards) AS jobs,
       (SELECT count(*) FROM job_card_assignment_offers) AS offers,
       (SELECT count(*) FROM job_card_activity_logs) AS activities,
       (SELECT count(*) FROM plan WHERE cls LIKE 'P%') AS pending_jobs,
       pg_size_pretty(pg_total_relation_size('job_card_activity_logs')) AS activity_size,
       pg_size_pretty(pg_total_relation_size('job_card_assignment_offers')) AS offer_size;
`;

const bindMembership = (query) => query
  .replaceAll('$1', `'${ORG}'`)
  .replaceAll('$2', '(SELECT at FROM evaluation_clock)');

const run = `
CREATE TEMP TABLE activity_members AS
${bindMembership(activityCtes)} SELECT id, due_at, offer_opened_at FROM ok;
CREATE TEMP TABLE column_members AS
${bindMembership(columnCtes)} SELECT id, due_at, offer_opened_at FROM ok;
DO $verify$
BEGIN
  IF EXISTS (
    SELECT 1 FROM plan p
    LEFT JOIN activity_members a ON a.id = p.job_id
    LEFT JOIN column_members b ON b.id = p.job_id
    WHERE (a.id IS NOT NULL) <> (p.cls IN ('P1','P2','P3','P4','P15'))
       OR (b.id IS NOT NULL) <> (p.cls IN ('P1','P2','P3','P4','P6','P15'))
       OR (a.id IS NOT NULL AND (a.due_at, a.offer_opened_at) IS DISTINCT FROM (b.due_at, b.offer_opened_at))
  ) THEN
    RAISE EXCEPTION 'Unexpected membership or sort key';
  END IF;
END
$verify$;
SELECT (SELECT count(*) FROM activity_members) AS activity_members,
       (SELECT count(*) FROM column_members) AS column_members,
       (SELECT count(*) FROM column_members b LEFT JOIN activity_members a USING(id) WHERE a.id IS NULL) AS duplicate_activity_difference,
       (SELECT min(due_at) FROM activity_members) = (SELECT min(due_at) FROM column_members) AS same_deadline;
PREPARE q_activity(uuid, timestamptz, timestamptz, timestamptz, uuid) AS ${activityCtes} ${page('ok')};
PREPARE q_column(uuid, timestamptz, timestamptz, timestamptz, uuid) AS ${columnCtes} ${page('ok')};
CREATE TEMP TABLE cursor_anchor AS
SELECT due_at, offer_opened_at AS opened_at, id
  FROM activity_members ORDER BY due_at, offer_opened_at, id OFFSET 24 LIMIT 1;
SELECT quote_literal(at) AS evaluated FROM evaluation_clock \\gset
SELECT quote_literal(due_at) AS anchor_due, quote_literal(opened_at) AS anchor_opened,
       quote_literal(id) AS anchor_id FROM cursor_anchor \\gset
\\echo == activity_first
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) EXECUTE q_activity('${ORG}', :evaluated, NULL, NULL, NULL);
\\echo == column_first
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) EXECUTE q_column('${ORG}', :evaluated, NULL, NULL, NULL);
\\echo == activity_continuation
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) EXECUTE q_activity('${ORG}', :evaluated, :anchor_due, :anchor_opened, :anchor_id);
\\echo == column_continuation
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) EXECUTE q_column('${ORG}', :evaluated, :anchor_due, :anchor_opened, :anchor_id);
`;
process.stdout.write(seed + run);
```
