import { avatarVersionSql } from '../people/avatar-version-sql.js';
import type { Pool } from 'pg';

import type { SafeUser } from '../auth/types.js';
import type { ReportsReadModel } from '../reports/ports.js';
import type {
  MessageUnreadSummary,
  OverviewQuery,
  OverviewUpcomingWork,
  StaffOverviewResponse,
  ManagementOverviewResponse,
  WorkTypeDistributionItem,
} from './types.js';

export interface OverviewReadModel {
  getStaffOverview(
    actor: SafeUser,
    query: OverviewQuery,
    requestTime: Date,
  ): Promise<Omit<StaffOverviewResponse, 'upcomingWork' | 'messageUnreadSummary'>>;
  getManagementOverview(
    actor: SafeUser,
    query: OverviewQuery,
    requestTime: Date,
  ): Promise<Omit<ManagementOverviewResponse, 'upcomingWork' | 'workTypeDistribution' | 'messageUnreadSummary'>>;
  getUpcomingWork?(
    actor: SafeUser,
    requestTime: Date,
  ): Promise<OverviewUpcomingWork>;
}

type RecentWorkRow = {
  id: string;
  title: string;
  customer_name: string | null;
  assignee_name: string | null;
  avatar_user_id: string | null;
  avatar_version: string | null;
  completed_at: Date;
};

type RecentNoteRow = {
  id: string;
  job_card_id: string;
  job_title: string;
  author_name: string;
  created_at: Date;
};

// Weekly Reports are administrative artifacts, not productive work: the
// recently-completed-work feed must not present one as completed service work.
const RECENT_COMPLETED_SQL = (includeSaleCapability: boolean) => `
SELECT j.id, j.title, c.name AS customer_name, assignee.name AS assignee_name,
  assignee.id AS avatar_user_id, ${avatarVersionSql('assignee')} AS avatar_version,
  j.manager_approved_at AS completed_at
FROM job_cards j
JOIN organizations o ON o.id = j.organization_id
LEFT JOIN customers c
  ON c.organization_id = j.organization_id AND c.id = j.customer_id
LEFT JOIN users assignee
  ON assignee.organization_id = j.organization_id AND assignee.id = j.assigned_to
WHERE j.organization_id = $1
  AND j.status = 'COMPLETED'
  AND j.type <> 'WEEKLY_REPORT'
  AND j.manager_approved_at >= ($2::date AT TIME ZONE o.timezone)
  AND j.manager_approved_at < (($3::date + 1) AT TIME ZONE o.timezone)
  AND ($4::uuid IS NULL OR j.assigned_to = $4)
  ${includeSaleCapability ? '' : "AND j.type <> 'SALE'"}
ORDER BY j.manager_approved_at DESC, j.id DESC
LIMIT 10`;

const RECENT_NOTES_SQL = (includeSaleCapability: boolean) => `
SELECT n.id, n.job_card_id, j.title AS job_title,
  COALESCE(n.author_name_snapshot, author.name) AS author_name, n.created_at
FROM job_card_notes n
JOIN job_cards j
  ON j.organization_id = n.organization_id AND j.id = n.job_card_id
JOIN organizations o ON o.id = n.organization_id
JOIN users author
  ON author.organization_id = n.organization_id AND author.id = n.author_id
WHERE n.organization_id = $1
  AND j.status <> 'INVALIDATED'
  AND n.created_at >= ($2::date AT TIME ZONE o.timezone)
  AND n.created_at < (($3::date + 1) AT TIME ZONE o.timezone)
  AND ($4::uuid IS NULL OR j.assigned_to = $4)
  ${includeSaleCapability ? '' : "AND j.type <> 'SALE'"}
ORDER BY n.created_at DESC, n.id DESC
LIMIT 10`;

export class PostgresOverviewRepository implements OverviewReadModel {
  constructor(
    private readonly pool: Pick<Pool, 'query'>,
    private readonly reports: Pick<
      ReportsReadModel,
      'getOne' | 'getDashboard' | 'getApprovalSummary'
    >,
  ) {}

  async getStaffOverview(
    actor: SafeUser,
    query: OverviewQuery,
    requestTime: Date,
  ) {
    const summary = await this.reports.getOne({
      organizationId: actor.organizationId,
      staffUserId: actor.id,
      requestedRange: query.requestedRange,
      ...(query.includeSaleCapability !== undefined ? { includeSaleCapability: query.includeSaleCapability } : {}),
      requestTime,
    });
    if (!summary) {
      throw new Error('Staff overview range could not be resolved.');
    }
    const [recentCompletedWork, recentNotes] = await this.recent(
      actor.organizationId,
      summary.range.from,
      summary.range.to,
      actor.id,
      query.includeSaleCapability,
    );
    return {
      scope: 'staff' as const,
      range: summary.range,
      generatedAt: requestTime.toISOString(),
      openJobCards: summary.counters.openJobCards,
      waitingApproval: summary.counters.waitingApproval,
      revisionRequested: summary.counters.revisionRequested,
      completedInPeriod: summary.counters.completedInPeriod,
      recentCompletedWork,
      recentNotes,
    };
  }

  async getManagementOverview(
    actor: SafeUser,
    query: OverviewQuery,
    requestTime: Date,
  ) {
    const input = {
      organizationId: actor.organizationId,
      requestedRange: query.requestedRange,
      ...(query.includeSaleCapability !== undefined ? { includeSaleCapability: query.includeSaleCapability } : {}),
      requestTime,
    };
    const [dashboard, approval] = await Promise.all([
      this.reports.getDashboard(input),
      this.reports.getApprovalSummary({
        ...(query.includeSaleCapability !== undefined ? { includeSaleCapability: query.includeSaleCapability } : {}),
        organizationId: actor.organizationId,
        requestTime,
      }),
    ]);
    const [recentCompletedWork, recentNotes] = await this.recent(
      actor.organizationId,
      dashboard.range.from,
      dashboard.range.to,
      null,
      query.includeSaleCapability,
    );
    return {
      scope: 'management' as const,
      range: dashboard.range,
      generatedAt: requestTime.toISOString(),
      active: dashboard.counters.activeJobCards,
      overdue: dashboard.counters.overdueJobCards,
      waitingApproval: dashboard.counters.waitingApproval,
      revisionRequested: dashboard.counters.revisionRequested,
      completedInPeriod: dashboard.counters.completedInPeriod,
      cancelledInPeriod: dashboard.counters.cancelledInPeriod,
      completionTrend: dashboard.completedTrend,
      approvalQueueSummary: {
        pendingCount: approval.pendingCount,
        oldestWaitingMinutes: approval.oldestWaitingMinutes,
      },
      recentCompletedWork,
      recentNotes,
    };
  }

  async getUpcomingWork(actor: SafeUser, requestTime: Date) {
    const from = requestTime.toISOString();
    const to = new Date(requestTime.valueOf() + 7 * 24 * 60 * 60 * 1_000).toISOString();
    const limit = actor.role === 'STAFF' ? 5 : 10;
    const result = await this.pool.query<{
      id: string; source: 'JOB' | 'MANUAL'; title: string; starts_at: Date;
      ends_at: Date | null; assigned_user_name: string;
      avatar_user_id: string; avatar_version: string | null;
    }>(
      `SELECT j.id, 'JOB'::text AS source, j.title, j.scheduled_at AS starts_at,
         j.scheduled_ends_at AS ends_at, u.name AS assigned_user_name,
         u.id AS avatar_user_id, ${avatarVersionSql('u')} AS avatar_version
       FROM job_cards j
       JOIN users u ON u.organization_id = j.organization_id AND u.id = j.assigned_to
       WHERE j.organization_id = $1
         AND ($2::text <> 'STAFF' OR j.assigned_to = $3)
         AND j.status IN ('NEW','ACCEPTED','IN_PROGRESS','WAITING_APPROVAL','REVISION_REQUESTED')
         AND j.scheduled_at >= $4 AND j.scheduled_at < $5
       UNION ALL
       SELECT e.id, 'MANUAL', e.title, e.starts_at, e.ends_at, u.name, u.id, ${avatarVersionSql('u')}
       FROM calendar_events e
       JOIN users u ON u.organization_id = e.organization_id AND u.id = e.assigned_user_id
       WHERE e.organization_id = $1
         AND ($2::text <> 'STAFF' OR e.assigned_user_id = $3)
         AND e.status = 'ACTIVE' AND e.starts_at >= $4 AND e.starts_at < $5
       ORDER BY starts_at ASC, source ASC, id ASC LIMIT $6`,
      [actor.organizationId, actor.role, actor.id, from, to, limit],
    );
    return {
      items: result.rows.map((row) => ({
        id: row.id,
        source: row.source,
        title: row.title,
        startsAt: row.starts_at.toISOString(),
        endsAt: row.ends_at?.toISOString() ?? null,
        assignedUserName: row.assigned_user_name,
        ...(row.avatar_user_id && row.avatar_version && {
          avatar: { userId: row.avatar_user_id, version: row.avatar_version },
        }),
        path: row.source === 'JOB'
          ? `/jobs/${row.id}`
          : `/calendar?event=${row.id}`,
      })),
      window: { from, to },
    };
  }

  private async recent(
    organizationId: string,
    from: string,
    to: string,
    staffUserId: string | null,
    includeSaleCapability?: boolean,
  ) {
    const values = [organizationId, from, to, staffUserId];
    // Legacy readers (capability absent or false) never see SALE rows or their
    // notes; the filter runs before ORDER BY/LIMIT so sales cannot displace
    // accessible rows from the fixed window.
    const includeSale = includeSaleCapability !== false;
    const [work, notes] = await Promise.all([
      this.pool.query<RecentWorkRow>(RECENT_COMPLETED_SQL(includeSale), values),
      this.pool.query<RecentNoteRow>(RECENT_NOTES_SQL(includeSale), values),
    ]);
    return [
      work.rows.map((row) => ({
        id: row.id,
        title: row.title,
        customerName: row.customer_name,
        assigneeName: row.assignee_name,
        ...(row.avatar_user_id && row.avatar_version && {
          avatar: { userId: row.avatar_user_id, version: row.avatar_version },
        }),
        completedAt: row.completed_at.toISOString(),
      })),
      notes.rows.map((row) => ({
        id: row.id,
        jobCardId: row.job_card_id,
        jobTitle: row.job_title,
        authorName: row.author_name,
        createdAt: row.created_at.toISOString(),
      })),
    ] as const;
  }
}
