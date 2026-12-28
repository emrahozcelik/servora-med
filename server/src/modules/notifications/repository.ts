import type { Pool, PoolClient } from 'pg';

import type {
  NotificationCursor,
  NotificationAppendInput,
  NotificationEntityType,
  NotificationKind,
  NotificationPage,
  NotificationRecord,
  NotificationViewer,
} from './types.js';

type NotificationRow = {
  id: string;
  organization_id: string;
  recipient_user_id: string;
  source_realtime_event_id: string;
  kind: NotificationKind;
  entity_type: NotificationEntityType;
  entity_id: string;
  outcome_job_type?: string | null;
  outcome_retracted?: boolean;
  created_at: Date;
  read_at: Date | null;
};

export type NotificationListQuery = Readonly<{
  limit: number;
  cursor: NotificationCursor | null;
}>;

export interface NotificationRepository {
  unreadCount(
    viewer: NotificationViewer,
    excludedEntityTypes?: readonly NotificationEntityType[],
  ): Promise<number>;
  list(
    viewer: NotificationViewer,
    query: NotificationListQuery,
    excludedEntityTypes?: readonly NotificationEntityType[],
  ): Promise<NotificationPage>;
  markRead(
    viewer: NotificationViewer,
    notificationId: string,
    excludedEntityTypes?: readonly NotificationEntityType[],
  ): Promise<NotificationRecord | null>;
  markReadByEntity(
    viewer: NotificationViewer,
    entityType: NotificationEntityType,
    entityId: string,
  ): Promise<number>;
  dismiss(
    viewer: NotificationViewer,
    notificationId: string,
    excludedEntityTypes?: readonly NotificationEntityType[],
  ): Promise<boolean>;
  clearRead(
    viewer: NotificationViewer,
    excludedEntityTypes?: readonly NotificationEntityType[],
  ): Promise<number>;
  clearAll(
    viewer: NotificationViewer,
    excludedEntityTypes?: readonly NotificationEntityType[],
  ): Promise<number>;
}

function mapNotification(row: NotificationRow): NotificationRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    recipientUserId: row.recipient_user_id,
    sourceRealtimeEventId: BigInt(row.source_realtime_event_id),
    kind: row.kind,
    entityType: row.entity_type,
    entityId: row.entity_id,
    outcomeJobType: row.outcome_job_type,
    outcomeRetracted: row.outcome_retracted,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

// Project only the card type and whether this specific activity retracted a response. No customer, notes or response text in a push.
// The same tenant-scoped projection serves the inbox, mark-read and push delivery.
export const OUTCOME_JOB_TYPE_SQL = `CASE WHEN notification.entity_type = 'job-card'
  AND notification.kind IN ('job.outcome_review_requested', 'job.outcome_review_answered')
  THEN (SELECT card.type FROM job_cards card
        WHERE card.organization_id = notification.organization_id AND card.id = notification.entity_id)
  END AS outcome_job_type,
  (notification.kind='job.outcome_review_answered' AND EXISTS (
    SELECT 1 FROM realtime_events event JOIN job_card_activity_logs log
      ON log.organization_id=event.organization_id AND log.id=event.source_activity_id
    WHERE event.organization_id=notification.organization_id AND event.id=notification.source_realtime_event_id
      AND log.job_card_id=notification.entity_id AND log.event_type='JOB_OUTCOME_REVIEW_ANSWERED'
      AND log.metadata->>'action'='WITHDRAW')) AS outcome_retracted`;

const NOTIFICATION_COLUMNS = `id, organization_id, recipient_user_id,
  source_realtime_event_id, kind, entity_type, entity_id, created_at, read_at`;

type WebPushAbandonReason = 'READ' | 'DISMISSED';

/**
 * The reason is a closed union mapped to a fixed SQL literal, so a value that
 * does not match one of these codes can never reach the statement text.
 */
const WEB_PUSH_ABANDON_ERROR_CODE_SQL: Record<WebPushAbandonReason, string> = {
  READ: `'READ'`,
  DISMISSED: `'DISMISSED'`,
};

/**
 * CTE that abandons the PENDING push deliveries of every notification updated
 * by the enclosing statement's `updated` CTE. It must stay in the same
 * statement as the notification update so both effects commit atomically.
 */
function abandonPendingPushesCte(reason: WebPushAbandonReason): string {
  return `abandoned AS (
         UPDATE web_push_deliveries
            SET state = 'ABANDONED',
                lease_token = NULL,
                lease_until = NULL,
                last_error_code = ${WEB_PUSH_ABANDON_ERROR_CODE_SQL[reason]},
                abandoned_at = NOW(),
                updated_at = NOW()
           FROM updated
          WHERE web_push_deliveries.organization_id = updated.organization_id
            AND web_push_deliveries.notification_id = updated.id
            AND web_push_deliveries.state = 'PENDING'
       )`;
}

export class PostgresNotificationTransaction {
  constructor(private readonly client: Pick<PoolClient, 'query'>) {}

  async append(
    input: NotificationAppendInput,
  ): Promise<readonly NotificationRecord[]> {
    if (input.drafts.length === 0) return [];

    const values: unknown[] = [];
    const rows = input.drafts.map((draft, index) => {
      const offset = index * 7;
      values.push(
        input.organizationId,
        draft.recipientUserId,
        input.sourceRealtimeEventId.toString(),
        draft.kind,
        draft.entityType,
        draft.entityId,
        input.createdAt,
      );
      return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4},
        $${offset + 5}, $${offset + 6}, $${offset + 7})`;
    });
    const result = await this.client.query<NotificationRow>(
      `INSERT INTO in_app_notifications
        (organization_id, recipient_user_id, source_realtime_event_id, kind,
         entity_type, entity_id, created_at)
       VALUES ${rows.join(', ')}
       ON CONFLICT (recipient_user_id, source_realtime_event_id) DO NOTHING
       RETURNING ${NOTIFICATION_COLUMNS}`,
      values,
    );
    return result.rows.map(mapNotification);
  }
}

export class PostgresNotificationRepository implements NotificationRepository {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  async unreadCount(
    viewer: NotificationViewer,
    excludedEntityTypes: readonly NotificationEntityType[] = [],
  ): Promise<number> {
    const values: unknown[] = [viewer.organizationId, viewer.userId];
    const excludedClause = excludedEntityTypes.length > 0
      ? 'AND NOT (entity_type = ANY($3))'
      : '';
    if (excludedEntityTypes.length > 0) values.push(excludedEntityTypes);
    const result = await this.pool.query<{ unread_count: number }>(
      `SELECT COUNT(*)::int AS unread_count
         FROM in_app_notifications
        WHERE organization_id = $1
          AND recipient_user_id = $2
          AND read_at IS NULL
          AND dismissed_at IS NULL
          ${excludedClause}`,
      values,
    );
    return result.rows[0]?.unread_count ?? 0;
  }

  async list(
    viewer: NotificationViewer,
    query: NotificationListQuery,
    excludedEntityTypes: readonly NotificationEntityType[] = [],
  ): Promise<NotificationPage> {
    const cursorClause = query.cursor
      ? 'AND (created_at, id) < ($3, $4)'
      : '';
    const values: unknown[] = query.cursor
      ? [
        viewer.organizationId,
        viewer.userId,
        query.cursor.createdAt,
        query.cursor.id,
        query.limit + 1,
      ]
      : [viewer.organizationId, viewer.userId, query.limit + 1];
    const limitParameter = query.cursor ? '$5' : '$3';
    let excludedClause = '';
    if (excludedEntityTypes.length > 0) {
      values.push(excludedEntityTypes);
      excludedClause = `AND NOT (entity_type = ANY($${values.length}))`;
    }
    const result = await this.pool.query<NotificationRow>(
      `SELECT id, organization_id, recipient_user_id, source_realtime_event_id,
              kind, entity_type, entity_id, created_at, read_at, ${OUTCOME_JOB_TYPE_SQL}
        FROM in_app_notifications notification
        WHERE organization_id = $1
          AND recipient_user_id = $2
          AND dismissed_at IS NULL
          ${excludedClause}
          ${cursorClause}
        ORDER BY created_at DESC, id DESC
        LIMIT ${limitParameter}`,
      values,
    );
    const rows = result.rows.slice(0, query.limit);
    const last = rows.at(-1);
    return {
      items: rows.map(mapNotification),
      nextCursor: result.rows.length > query.limit && last
        ? { createdAt: last.created_at, id: last.id }
        : null,
    };
  }

  async markRead(
    viewer: NotificationViewer,
    notificationId: string,
    excludedEntityTypes: readonly NotificationEntityType[] = [],
  ): Promise<NotificationRecord | null> {
    const values: unknown[] = [viewer.organizationId, viewer.userId, notificationId];
    const excludedClause = excludedEntityTypes.length > 0
      ? 'AND NOT (entity_type = ANY($4))'
      : '';
    if (excludedEntityTypes.length > 0) values.push(excludedEntityTypes);
    const result = await this.pool.query<NotificationRow>(
      `WITH updated AS (
         UPDATE in_app_notifications
            SET read_at = COALESCE(read_at, NOW())
          WHERE organization_id = $1
            AND recipient_user_id = $2
            AND id = $3
            ${excludedClause}
         RETURNING id, organization_id, recipient_user_id, source_realtime_event_id,
                   kind, entity_type, entity_id, created_at, read_at
       ),
       ${abandonPendingPushesCte('READ')}
       SELECT id, organization_id, recipient_user_id, source_realtime_event_id,
              kind, entity_type, entity_id, created_at, read_at, ${OUTCOME_JOB_TYPE_SQL}
         FROM updated notification`,
      values,
    );
    const row = result.rows[0];
    return row ? mapNotification(row) : null;
  }

  async markReadByEntity(
    viewer: NotificationViewer,
    entityType: NotificationEntityType,
    entityId: string,
  ): Promise<number> {
    const result = await this.pool.query<{ marked_count: string }>(
      `WITH updated AS (
         UPDATE in_app_notifications
            SET read_at = NOW()
          WHERE organization_id = $1
            AND recipient_user_id = $2
            AND entity_type = $3
            AND entity_id = $4
            AND dismissed_at IS NULL
            AND read_at IS NULL
         RETURNING id, organization_id
       ),
       ${abandonPendingPushesCte('READ')}
       SELECT COUNT(*)::text AS marked_count
         FROM updated`,
      [viewer.organizationId, viewer.userId, entityType, entityId],
    );
    return Number(result.rows[0]?.marked_count ?? '0');
  }

  /**
   * Dismiss covers read and unread notifications alike: read_at is never
   * touched, so an unread dismissal stays historically unread. Newly dismissed
   * rows abandon their PENDING push deliveries with a DISMISSED reason inside
   * the same statement (READ would lie while read_at remains NULL).
   */
  async dismiss(
    viewer: NotificationViewer,
    notificationId: string,
    excludedEntityTypes: readonly NotificationEntityType[] = [],
  ): Promise<boolean> {
    const values: unknown[] = [viewer.organizationId, viewer.userId, notificationId];
    const excludedClause = excludedEntityTypes.length > 0
      ? 'AND NOT (entity_type = ANY($4))'
      : '';
    if (excludedEntityTypes.length > 0) values.push(excludedEntityTypes);
    const result = await this.pool.query<{ id: string }>(
      `WITH updated AS (
         UPDATE in_app_notifications
            SET dismissed_at = COALESCE(dismissed_at, NOW())
          WHERE organization_id = $1
            AND recipient_user_id = $2
            AND id = $3
            ${excludedClause}
         RETURNING id, organization_id
       ),
       ${abandonPendingPushesCte('DISMISSED')}
       SELECT id FROM updated`,
      values,
    );
    return result.rows.length > 0;
  }

  async clearRead(
    viewer: NotificationViewer,
    excludedEntityTypes: readonly NotificationEntityType[] = [],
  ): Promise<number> {
    const values: unknown[] = [viewer.organizationId, viewer.userId];
    const excludedClause = excludedEntityTypes.length > 0
      ? 'AND NOT (entity_type = ANY($3))'
      : '';
    if (excludedEntityTypes.length > 0) values.push(excludedEntityTypes);
    const result = await this.pool.query<{ id: string }>(
      `UPDATE in_app_notifications
          SET dismissed_at = COALESCE(dismissed_at, NOW())
        WHERE organization_id = $1
          AND recipient_user_id = $2
          AND read_at IS NOT NULL
          AND dismissed_at IS NULL
          ${excludedClause}
       RETURNING id`,
      values,
    );
    return result.rows.length;
  }

  /**
   * Global viewer clear: soft-dismisses every non-dismissed notification,
   * read or unread. read_at is preserved, so unread rows stay historically
   * unread. PENDING pushes of newly dismissed rows are abandoned atomically.
   */
  async clearAll(
    viewer: NotificationViewer,
    excludedEntityTypes: readonly NotificationEntityType[] = [],
  ): Promise<number> {
    const values: unknown[] = [viewer.organizationId, viewer.userId];
    const excludedClause = excludedEntityTypes.length > 0
      ? 'AND NOT (entity_type = ANY($3))'
      : '';
    if (excludedEntityTypes.length > 0) values.push(excludedEntityTypes);
    const result = await this.pool.query<{ cleared_count: string }>(
      `WITH updated AS (
         UPDATE in_app_notifications
            SET dismissed_at = COALESCE(dismissed_at, NOW())
          WHERE organization_id = $1
            AND recipient_user_id = $2
            AND dismissed_at IS NULL
            ${excludedClause}
         RETURNING id, organization_id
       ),
       ${abandonPendingPushesCte('DISMISSED')}
       SELECT COUNT(*)::text AS cleared_count
         FROM updated`,
      values,
    );
    return Number(result.rows[0]?.cleared_count ?? '0');
  }
}
