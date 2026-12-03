import type { Pool } from 'pg';
import { interventionDataScopeSql } from './intervention-data-scope.js';

import { activeInterventionMembershipSql, refreshInstantSql } from './intervention-queue-repository.js';
import {
  verifiedRecoveryEvidenceSql,
  type RecoveryEvidenceV1,
} from './intervention-recovery-evidence.js';
import type {
  InterventionTrackingItem, InterventionTrackingQuery,
  InterventionTrackingRead, InterventionTrackingReadPort,
} from './intervention-tracking.js';
import {
  assignmentOfferNeedsActionSql, latestAssignmentOfferLateralSql,
  openChangeRequestStateSql, unacceptedPastStartSql,
} from './repository.js';

type TrackingRow = {
  id: string;
  job_card_id: string;
  type: InterventionTrackingItem['jobType'];
  title: string;
  priority: InterventionTrackingItem['priority'];
  customer_id: string | null;
  customer_name: string | null;
  assigned_to: string;
  assignee_name: string | null;
  assignee_active: boolean | null;
  scheduled_utc: string | null;
  scheduled_ends_utc: string | null;
  opened_utc: string;
  opened_reason: InterventionTrackingItem['offer']['openedReason'];
  opened_by: string;
  due_utc: string;
  evidence: RecoveryEvidenceV1;
};

type TrackingResult = {
  total_jobs: number;
  refresh_at: Date | null;
  items: TrackingRow[];
};

const ownership = { job: 'j', latest: 'latest', requestTime: '$2::timestamptz' };
const order = 'acceptance_due_at, opened_at, job_card_id';
const utc = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export function interventionTrackingMembershipCtes(scope: string) {
  return `candidates AS (
    SELECT latest.id, j.organization_id, j.id AS job_card_id, j.type, j.title, j.priority,
           j.customer_id, j.assigned_to, j.scheduled_at, j.scheduled_ends_at,
           latest.opened_at, latest.opened_by, latest.opened_reason, latest.acceptance_due_at
      FROM job_cards j
      JOIN ${latestAssignmentOfferLateralSql({
        job: 'j', latest: 'latest',
        columns: `o.id, o.assignee_user_id, o.state, o.urgent_reason, o.acceptance_due_at,
                  o.opened_at, o.opened_reason, o.opened_by, o.close_reason`,
      })} ON TRUE
      LEFT JOIN job_card_change_requests cr
        ON cr.organization_id = j.organization_id AND cr.job_card_id = j.id
       AND ${openChangeRequestStateSql('cr')}
     WHERE j.organization_id = $1::uuid AND ${interventionDataScopeSql('j', scope)}
       AND j.status = 'NEW'
       AND j.type IN ('PRODUCT_DELIVERY', 'SALES_MEETING')
       AND latest.state = 'OPEN' AND latest.urgent_reason IS NULL
       AND isfinite(latest.acceptance_due_at) AND latest.acceptance_due_at > ${ownership.requestTime}
       AND isfinite(latest.opened_at) AND latest.assignee_user_id = j.assigned_to
       AND NOT ${activeInterventionMembershipSql({
         offerCase: assignmentOfferNeedsActionSql(ownership),
         pastStartCase: unacceptedPastStartSql(ownership),
         requestId: 'cr.id',
       })}
  ), verified AS MATERIALIZED (
    SELECT candidate.*, ${verifiedRecoveryEvidenceSql({ offer: 'candidate' })} AS evidence
      FROM candidates candidate
  ), members AS MATERIALIZED (
    SELECT * FROM verified WHERE evidence IS NOT NULL
  )`;
}

const trackingSql = `
  WITH ${interventionTrackingMembershipCtes('$7')}, page AS (
    SELECT *
      FROM members
     WHERE $4::timestamptz IS NULL OR (acceptance_due_at, opened_at, job_card_id)
           > ($4::timestamptz, $5::timestamptz, $6::uuid)
     ORDER BY ${order}
     LIMIT $3::int
  ), projected AS (
    SELECT page.*, c.name AS customer_name, u.name AS assignee_name, u.is_active AS assignee_active,
           ${utc('page.opened_at')} AS opened_utc, ${utc('page.acceptance_due_at')} AS due_utc,
           ${utc('page.scheduled_at')} AS scheduled_utc, ${utc('page.scheduled_ends_at')} AS scheduled_ends_utc
      FROM page
      LEFT JOIN customers c ON c.organization_id = page.organization_id AND c.id = page.customer_id
      LEFT JOIN users u ON u.organization_id = page.organization_id AND u.id = page.assigned_to
  ), totals AS (
    SELECT count(*)::int AS total_jobs, min(acceptance_due_at) AS refresh_at FROM members
  )
  SELECT total_jobs, ${refreshInstantSql('refresh_at')} AS refresh_at,
         COALESCE((SELECT jsonb_agg(projected ORDER BY ${order}) FROM projected), '[]'::jsonb) AS items
    FROM totals
`;

function mapRow(row: TrackingRow): InterventionTrackingRead['rows'][number] {
  return {
    key: [row.due_utc, row.opened_utc, row.job_card_id],
    item: {
      jobCardId: row.job_card_id, jobType: row.type, title: row.title, priority: row.priority,
      customer: row.customer_id === null ? null : { id: row.customer_id, name: row.customer_name ?? 'Belirtilmedi' },
      assignee: { id: row.assigned_to, name: row.assignee_name ?? 'Belirtilmedi', active: row.assignee_active === true },
      scheduledAt: row.scheduled_utc, scheduledEndsAt: row.scheduled_ends_utc,
      offer: {
        id: row.id, openedAt: row.opened_utc, openedReason: row.opened_reason,
        openedByUserId: row.opened_by, acceptanceDueAt: row.due_utc,
      },
      recovery: { sources: row.evidence.sources, continuesOfferId: row.evidence.continuesOfferId ?? null },
    },
  };
}

export class PostgresInterventionTrackingReader implements InterventionTrackingReadPort {
  constructor(private readonly pool: Pool) {}

  async read(input: InterventionTrackingQuery): Promise<InterventionTrackingRead> {
    const { organizationId, evaluatedAt, limit, after, dataScope } = input;
    const { rows: [result] } = await this.pool.query<TrackingResult>(trackingSql, [
      organizationId, evaluatedAt, limit, ...(after ?? [null, null, null]), dataScope,
    ]);
    return {
      totalJobs: result.total_jobs, nextRefreshAt: result.refresh_at?.toISOString() ?? null,
      rows: result.items.map(mapRow),
    };
  }
}
