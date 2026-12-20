import type { Pool, PoolClient } from 'pg';

import { acquireRealtimeOrderingLock } from '../realtime/ordering.js';
import type {
  ConversationContextType,
  ConversationListCursor,
  ConversationListView,
  ConversationListItem,
  ConversationListPage,
  ConversationParticipantRecord,
  ConversationParticipantSummary,
  ConversationRecord,
  DirectKey,
  MessageCursor,
  MessagePage,
  MessageRecord,
  MessagingActivityAction,
  MessagingActivityRecord,
  RecipientListItem,
  MessagingNotificationInput,
} from './types.js';

type ConversationRow = {
  id: string;
  organization_id: string;
  direct_key: string;
  context_type: ConversationContextType;
  job_id: string | null;
  customer_id: string | null;
  title: string | null;
  created_at: Date;
  updated_at: Date;
};

type ParticipantRow = {
  conversation_id: string;
  user_id: string;
  organization_id: string;
  last_read_message_id: string | null;
  created_at: Date;
};

type MessageRow = {
  id: string;
  conversation_id: string;
  organization_id: string;
  sender_user_id: string;
  sender_name: string;
  client_action_id: string;
  body: string;
  created_at: Date;
};

/**
 * listMessages additionally selects a canonical UTC microsecond rendering
 * of created_at, used only for the keyset pagination boundary. Produced
 * explicitly in UTC so the emitted string is stable regardless of the
 * PostgreSQL session TimeZone.
 */
type MessageCursorRow = MessageRow & {
  created_at_exact: string;
};

type ConversationListItemRow = {
  id: string;
  direct_key: string;
  context_type: ConversationContextType;
  job_id: string | null;
  job_title: string | null;
  customer_id: string | null;
  customer_name: string | null;
  title: string | null;
  participant_name: string;
  participant_id: string;
  participant_is_active: boolean;
  participants: unknown;
  unread_count: string;
  last_activity_at: Date;
  updated_at: Date;
};

type RecipientRow = {
  id: string;
  name: string;
  role: string;
  is_active: boolean;
};

type MessagingActivityRow = {
  id: string;
  organization_id: string;
  conversation_id: string;
  actor_user_id: string;
  action: MessagingActivityAction;
  client_action_id: string;
  details: Record<string, unknown> | null;
  created_at: Date;
};

function mapParticipantSummaries(value: unknown): readonly ConversationParticipantSummary[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      return { userId: '', name: '', isActive: false, avatarVersion: null };
    }
    const record = entry as Record<string, unknown>;
    return {
      userId: typeof record.userId === 'string' ? record.userId : '',
      name: typeof record.name === 'string' ? record.name : '',
      isActive: record.isActive === true,
      avatarVersion: typeof record.avatarVersion === 'string' ? record.avatarVersion : null,
    };
  });
}

function mapConversation(row: ConversationRow): ConversationRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    directKey: row.direct_key,
    contextType: row.context_type,
    jobId: row.job_id,
    customerId: row.customer_id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMessage(row: MessageRow): MessageRecord {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    organizationId: row.organization_id,
    senderUserId: row.sender_user_id,
    senderName: row.sender_name,
    clientActionId: row.client_action_id,
    body: row.body,
    createdAt: row.created_at,
  };
}

function mapActivity(row: MessagingActivityRow): MessagingActivityRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    conversationId: row.conversation_id,
    actorUserId: row.actor_user_id,
    action: row.action,
    clientActionId: row.client_action_id,
    createdAt: row.created_at,
  };
}
type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

type AssignmentActivityLookupRow = {
  id: string;
  eventType: string;
  oldValue: unknown;
  newValue: unknown;
};

async function queryAssignmentActivityById(
  db: Queryable,
  organizationId: string,
  jobId: string,
  activityId: string,
): Promise<AssignmentActivityLookupRow | null> {
  const result = await db.query<{
    id: string; event_type: string; old_value: unknown; new_value: unknown;
  }>(
    `SELECT id, event_type, old_value, new_value
       FROM job_card_activity_logs
      WHERE organization_id = $1 AND job_card_id = $2 AND id = $3`,
    [organizationId, jobId, activityId],
  );
  return result.rows[0]
    ? {
        id: result.rows[0].id,
        eventType: result.rows[0].event_type,
        oldValue: result.rows[0].old_value,
        newValue: result.rows[0].new_value,
      }
    : null;
}

async function queryLatestAssignmentActivityId(
  db: Queryable,
  organizationId: string,
  jobId: string,
): Promise<string | null> {
  const result = await db.query<{ id: string }>(
    `SELECT id
       FROM job_card_activity_logs
      WHERE organization_id = $1 AND job_card_id = $2
        AND event_type = 'JOB_ASSIGNED'
      ORDER BY created_at DESC, id DESC
      LIMIT 1`,
    [organizationId, jobId],
  );
  return result.rows[0]?.id ?? null;
}

export interface MessagingRepository {
  findConversationByDirectKey(
    organizationId: string,
    directKey: string,
  ): Promise<ConversationRecord | null>;

  findConversationById(
    organizationId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null>;

  findCanonicalJobConversation(
    organizationId: string,
    jobId: string,
  ): Promise<ConversationRecord | null>;

  createConversation(
    organizationId: string,
    directKey: DirectKey,
    contextType: ConversationContextType,
    jobId: string | null,
    customerId: string | null,
    title: string | null,
  ): Promise<ConversationRecord>;

  addParticipants(
    organizationId: string,
    conversationId: string,
    userIds: readonly string[],
  ): Promise<readonly ConversationParticipantRecord[]>;

  findParticipants(
    organizationId: string,
    conversationId: string,
  ): Promise<readonly ConversationParticipantRecord[]>;

  findParticipantsWithUsers(
    organizationId: string,
    conversationId: string,
  ): Promise<readonly ConversationParticipantSummary[]>;

  listConversations(
    organizationId: string,
    userId: string,
    role: string,
    cursor: ConversationListCursor | null,
    limit: number,
    view?: ConversationListView,
  ): Promise<ConversationListPage>;

  listMessages(
    organizationId: string,
    conversationId: string,
    cursor: MessageCursor | null,
    limit: number,
  ): Promise<MessagePage>;

  insertMessage(
    organizationId: string,
    conversationId: string,
    senderUserId: string,
    clientActionId: string,
    body: string,
  ): Promise<MessageRecord>;

  findMessageByClientAction(
    conversationId: string,
    senderUserId: string,
    clientActionId: string,
  ): Promise<MessageRecord | null>;

  getUnreadCount(
    organizationId: string,
    userId: string,
    role: string,
  ): Promise<number>;

  getUnreadCountByConversation(
    organizationId: string,
    userId: string,
    conversationId: string,
  ): Promise<number>;

  markRead(
    organizationId: string,
    userId: string,
    conversationId: string,
    messageId: string,
  ): Promise<void>;

  getAuthorizedRecipients(
    organizationId: string,
    userId: string,
    role: string,
    contextType: ConversationContextType,
  ): Promise<readonly RecipientListItem[]>;

  findAssignmentActivityById(
    organizationId: string,
    jobId: string,
    activityId: string,
  ): Promise<AssignmentActivityLookupRow | null>;

  findLatestAssignmentActivityId(
    organizationId: string,
    jobId: string,
  ): Promise<string | null>;
}

export class PostgresMessagingRepository implements MessagingRepository {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  async findConversationByDirectKey(
    organizationId: string,
    directKey: string,
  ): Promise<ConversationRecord | null> {
    const result = await this.pool.query<ConversationRow>(
      `SELECT id, organization_id, direct_key, context_type, job_id,
              customer_id, title, created_at, updated_at
         FROM conversations
        WHERE organization_id = $1 AND direct_key = $2`,
      [organizationId, directKey],
    );
    return result.rows[0] ? mapConversation(result.rows[0]) : null;
  }

  async findConversationById(
    organizationId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null> {
    const result = await this.pool.query<ConversationRow>(
      `SELECT id, organization_id, direct_key, context_type, job_id,
              customer_id, title, created_at, updated_at
         FROM conversations
        WHERE organization_id = $1 AND id = $2`,
      [organizationId, conversationId],
    );
    return result.rows[0] ? mapConversation(result.rows[0]) : null;
  }

  async findCanonicalJobConversation(
    organizationId: string,
    jobId: string,
  ): Promise<ConversationRecord | null> {
    const result = await this.pool.query<ConversationRow>(
      `SELECT id, organization_id, direct_key, context_type, job_id,
              customer_id, title, created_at, updated_at
         FROM conversations
        WHERE organization_id = $1
          AND context_type = 'JOB'
          AND job_id = $2`,
      [organizationId, jobId],
    );
    return result.rows[0] ? mapConversation(result.rows[0]) : null;
  }

  async createConversation(
    organizationId: string,
    directKey: DirectKey,
    contextType: ConversationContextType,
    jobId: string | null,
    customerId: string | null,
    title: string | null,
  ): Promise<ConversationRecord> {
    const result = await this.pool.query<ConversationRow>(
      `INSERT INTO conversations
         (organization_id, direct_key, context_type, job_id, customer_id, title)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (organization_id, direct_key) DO UPDATE SET updated_at = NOW()
       RETURNING id, organization_id, direct_key, context_type, job_id,
                 customer_id, title, created_at, updated_at`,
      [organizationId, directKey, contextType, jobId, customerId, title],
    );
    return mapConversation(result.rows[0]);
  }

  async addParticipants(
    organizationId: string,
    conversationId: string,
    userIds: readonly string[],
  ): Promise<readonly ConversationParticipantRecord[]> {
    if (userIds.length === 0) return [];
    const values: unknown[] = [];
    const rows = userIds.map((userId, index) => {
      const offset = index * 3;
      values.push(conversationId, userId, organizationId);
      return `($${offset + 1}, $${offset + 2}, $${offset + 3})`;
    });
    const result = await this.pool.query<ParticipantRow>(
      `INSERT INTO conversation_participants (conversation_id, user_id, organization_id)
       VALUES ${rows.join(', ')}
       ON CONFLICT (conversation_id, user_id) DO NOTHING
       RETURNING conversation_id, user_id, organization_id, last_read_message_id, created_at`,
      values,
    );
    return result.rows.map((row) => ({
      conversationId: row.conversation_id,
      userId: row.user_id,
      organizationId: row.organization_id,
      lastReadMessageId: row.last_read_message_id,
      createdAt: row.created_at,
    }));
  }

  async findParticipants(
    organizationId: string,
    conversationId: string,
  ): Promise<readonly ConversationParticipantRecord[]> {
    const result = await this.pool.query<ParticipantRow>(
      `SELECT conversation_id, user_id, organization_id, last_read_message_id, created_at
         FROM conversation_participants
        WHERE organization_id = $1 AND conversation_id = $2`,
      [organizationId, conversationId],
    );
    return result.rows.map((row) => ({
      conversationId: row.conversation_id,
      userId: row.user_id,
      organizationId: row.organization_id,
      lastReadMessageId: row.last_read_message_id,
      createdAt: row.created_at,
    }));
  }

  async findParticipantsWithUsers(
    organizationId: string,
    conversationId: string,
  ): Promise<readonly ConversationParticipantSummary[]> {
    const result = await this.pool.query<{
      user_id: string;
      name: string;
      is_active: boolean;
      avatar_version: string | null;
    }>(
      `SELECT u.id AS user_id,
              u.name,
              u.is_active,
              (SELECT a.sha256 FROM user_avatars a WHERE a.organization_id = u.organization_id AND a.user_id = u.id) AS avatar_version
         FROM conversation_participants cp
         JOIN users u
           ON u.organization_id = cp.organization_id AND u.id = cp.user_id
        WHERE cp.organization_id = $1 AND cp.conversation_id = $2
        ORDER BY cp.created_at ASC, u.id ASC`,
      [organizationId, conversationId],
    );
    return result.rows.map((row) => ({
      userId: row.user_id,
      name: row.name,
      isActive: row.is_active,
      avatarVersion: row.avatar_version ?? null,
    }));
  }

  async listConversations(
    organizationId: string,
    userId: string,
    role: string,
    cursor: ConversationListCursor | null,
    limit: number,
    view: ConversationListView = 'active',
  ): Promise<ConversationListPage> {
    const cursorClause = cursor
      ? `AND (c.updated_at, c.id) < ($${cursor ? 4 : 0}, $${cursor ? 5 : 0})`
      : '';
    const limitParam = cursor ? '$6' : '$4';
    const values: unknown[] = [organizationId, userId, role];
    if (cursor) {
      values.push(cursor.updatedAt, cursor.id);
    }
    values.push(limit + 1);

    // JOB conversations are resource-authorized: STAFF actors only see the
    // threads for JobCards currently assigned to them. ADMIN/MANAGER reach
    // every org JobCard (authoritative job-cards actorCanReachJob semantics).
    const staffJobFilter = `AND ($3::text <> 'STAFF'
             OR c.context_type <> 'JOB'
             OR (j.organization_id IS NOT NULL AND j.assigned_to = $2))`;

    // Organization-wide MANAGER/ADMIN RBAC: persisted membership is no longer
    // an authorization gate for ADMIN/MANAGER, so their conversation list is
    // org-wide. STAFF remains participant-scoped. The unread FILTER additionally
    // requires a participant row so a non-participant MANAGER/ADMIN never
    // receives a fabricated unread count (access authority != read-state
    // subscription; nonparticipant read-state is a documented idempotent no-op).
    const participantJoin = role === 'STAFF'
      ? `JOIN conversation_participants cp
           ON cp.conversation_id = c.id AND cp.user_id = $2 AND cp.organization_id = c.organization_id`
      : `LEFT JOIN conversation_participants cp
           ON cp.conversation_id = c.id AND cp.user_id = $2 AND cp.organization_id = c.organization_id`;
    const archiveFilter = view === 'archived'
      ? 'AND cus.archived_at IS NOT NULL'
      : 'AND cus.archived_at IS NULL';

    const result = await this.pool.query<ConversationListItemRow>(
      `SELECT c.id, c.direct_key, c.context_type, c.job_id,
              c.customer_id, c.title,
              j.title AS job_title,
              cu.name AS customer_name,
              other.name AS participant_name,
              other.id AS participant_id,
              other.is_active AS participant_is_active,
              COALESCE(other_participants.participants, '[]'::jsonb) AS participants,
              COUNT(m.id) FILTER (
                WHERE m.sender_user_id <> $2
                  AND cp.user_id = $2
                  AND (cp.last_read_message_id IS NULL
                       OR (m.created_at, m.id) > (rm.created_at, rm.id))
              ) AS unread_count,
              COALESCE(
                (SELECT MAX(msgs.created_at) FROM messages msgs WHERE msgs.conversation_id = c.id),
                c.created_at
              ) AS last_activity_at,
              c.updated_at
         FROM conversations c
         ${participantJoin}
         LEFT JOIN conversation_user_states cus
           ON cus.organization_id = c.organization_id
          AND cus.conversation_id = c.id
          AND cus.user_id = $2
         LEFT JOIN LATERAL (
           SELECT u.id, u.name, u.is_active
             FROM conversation_participants other_cp
             JOIN users u
               ON u.organization_id = other_cp.organization_id AND u.id = other_cp.user_id
            WHERE other_cp.conversation_id = c.id AND other_cp.user_id <> $2
            ORDER BY other_cp.created_at ASC, u.id ASC
            LIMIT 1
         ) other ON TRUE
         LEFT JOIN LATERAL (
           SELECT jsonb_agg(
                    jsonb_build_object(
                      'userId', u.id,
                      'name', u.name,
                      'isActive', u.is_active,
                      'avatarVersion', (SELECT a.sha256 FROM user_avatars a WHERE a.organization_id = u.organization_id AND a.user_id = u.id)
                    ) ORDER BY p.created_at ASC, u.id ASC
                  ) AS participants
             FROM conversation_participants p
             JOIN users u
               ON u.organization_id = p.organization_id AND u.id = p.user_id
            WHERE p.conversation_id = c.id
         ) other_participants ON TRUE
         LEFT JOIN messages rm
           ON rm.conversation_id = c.id AND rm.id = cp.last_read_message_id
         LEFT JOIN job_cards j
           ON j.organization_id = c.organization_id AND j.id = c.job_id
         LEFT JOIN customers cu
           ON cu.organization_id = c.organization_id AND cu.id = c.customer_id
         LEFT JOIN messages m
           ON m.conversation_id = c.id
        WHERE c.organization_id = $1
          AND ($3::text = 'STAFF' OR cp.user_id = $2 OR cp.user_id IS NULL)
          ${staffJobFilter}
          ${archiveFilter}
          ${cursorClause}
        GROUP BY c.id, c.direct_key, c.context_type, c.job_id,
                 c.customer_id, c.title, j.title, cu.name,
                 other.name, other.id, other.is_active,
                 other_participants.participants,
                 cp.last_read_message_id, c.updated_at, c.created_at
        ORDER BY c.updated_at DESC, c.id DESC
        LIMIT ${limitParam}`,
      values,
    );

    const rows = result.rows.slice(0, limit);
    const last = rows.at(-1);
    return {
      items: rows.map((row) => ({
        id: row.id,
        directKey: row.direct_key,
        contextType: row.context_type,
        jobId: row.job_id,
        jobTitle: row.job_title,
        customerId: row.customer_id,
        customerName: row.customer_name ?? null,
        title: row.title,
        participantName: row.participant_name ?? '',
        participantId: row.participant_id ?? '',
        participantIsActive: row.participant_is_active ?? false,
        participants: mapParticipantSummaries(row.participants),
        unreadCount: parseInt(row.unread_count, 10),
        lastActivityAt: row.last_activity_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      })),
      nextCursor: result.rows.length > limit && last
        ? { updatedAt: last.updated_at, id: last.id }
        : null,
    };
  }

  async listMessages(
    organizationId: string,
    conversationId: string,
    cursor: MessageCursor | null,
    limit: number,
  ): Promise<MessagePage> {
    const cursorClause = cursor
      ? `AND (m.created_at, m.id) < ($3::timestamptz, $4)`
      : '';
    const limitParam = cursor ? '$5' : '$3';
    const values: unknown[] = [organizationId, conversationId];
    if (cursor) {
      // Prefer the exact microsecond boundary; fall back to the millisecond
      // Date for legacy cursors that predate exact-boundary issuance.
      values.push(cursor.createdAtExact ?? cursor.createdAt, cursor.id);
    }
    values.push(limit + 1);

    // Query DESC (newest first) to get the bounded window; return ASC for display
    const result = await this.pool.query<MessageCursorRow>(
      `SELECT m.id, m.conversation_id, m.organization_id, m.sender_user_id,
              u.name AS sender_name,
              m.client_action_id, m.body, m.created_at,
              to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                AS created_at_exact
         FROM messages m
         JOIN users u
           ON u.organization_id = m.organization_id AND u.id = m.sender_user_id
        WHERE m.organization_id = $1
          AND m.conversation_id = $2
          ${cursorClause}
        ORDER BY m.created_at DESC, m.id DESC
        LIMIT ${limitParam}`,
      values,
    );

    const rows = result.rows.map(mapMessage);       // DESC: newest first
    const selected = rows.slice(0, limit);           // newest `limit` in DESC order
    const items = [...selected].reverse();           // ASC for display
    const cursorRow = selected[selected.length - 1]; // oldest in selected
    // Raw row for the exact boundary: mapMessage intentionally keeps only
    // the millisecond display Date, while created_at_exact carries the full
    // PostgreSQL microsecond precision for the next keyset boundary.
    const cursorSourceRow = result.rows[selected.length - 1];
    const hasMore = result.rows.length > limit;
    return {
      items,
      nextCursor: hasMore && cursorRow && cursorSourceRow
        ? {
          createdAt: cursorRow.createdAt,
          createdAtExact: cursorSourceRow.created_at_exact,
          id: cursorRow.id,
        }
        : null,
    };
  }

  async insertMessage(
    organizationId: string,
    conversationId: string,
    senderUserId: string,
    clientActionId: string,
    body: string,
  ): Promise<MessageRecord> {
    const result = await this.pool.query<MessageRow>(
      `WITH ins AS (
         INSERT INTO messages (organization_id, conversation_id, sender_user_id, client_action_id, body)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (conversation_id, sender_user_id, client_action_id) DO NOTHING
         RETURNING id, conversation_id, organization_id, sender_user_id, client_action_id, body, created_at
       )
       SELECT ins.*, u.name AS sender_name
         FROM ins
         JOIN users u
           ON u.organization_id = ins.organization_id AND u.id = ins.sender_user_id`,
      [organizationId, conversationId, senderUserId, clientActionId, body],
    );
    const row = result.rows[0];
    if (!row) return null as unknown as MessageRecord;
    return mapMessage(row);
  }

  async findMessageByClientAction(
    conversationId: string,
    senderUserId: string,
    clientActionId: string,
  ): Promise<MessageRecord | null> {
    const result = await this.pool.query<MessageRow>(
      `SELECT m.id, m.conversation_id, m.organization_id, m.sender_user_id,
              u.name AS sender_name,
              m.client_action_id, m.body, m.created_at
         FROM messages m
         JOIN users u
           ON u.organization_id = m.organization_id AND u.id = m.sender_user_id
        WHERE m.conversation_id = $1
          AND m.sender_user_id = $2
          AND m.client_action_id = $3`,
      [conversationId, senderUserId, clientActionId],
    );
    return result.rows[0] ? mapMessage(result.rows[0]) : null;
  }

  async getUnreadCount(
    organizationId: string,
    userId: string,
    role: string,
  ): Promise<number> {
    const result = await this.pool.query<{ unread_count: string }>(
      `SELECT COUNT(*) AS unread_count
         FROM messages m
         JOIN conversation_participants cp
           ON cp.conversation_id = m.conversation_id
          AND cp.user_id = $2
          AND cp.organization_id = m.organization_id
         JOIN conversations c
           ON c.organization_id = m.organization_id AND c.id = m.conversation_id
         LEFT JOIN job_cards j
           ON j.organization_id = c.organization_id AND j.id = c.job_id
         LEFT JOIN messages rm
           ON rm.conversation_id = m.conversation_id AND rm.id = cp.last_read_message_id
        WHERE m.organization_id = $1
          AND m.sender_user_id <> $2
          AND (cp.last_read_message_id IS NULL
               OR (m.created_at, m.id) > (rm.created_at, rm.id))
          AND ($3::text <> 'STAFF'
               OR c.context_type <> 'JOB'
               OR (j.organization_id IS NOT NULL AND j.assigned_to = $2))`,
      [organizationId, userId, role],
    );
    return parseInt(result.rows[0]?.unread_count ?? '0', 10);
  }

  async getUnreadCountByConversation(
    organizationId: string,
    userId: string,
    conversationId: string,
  ): Promise<number> {
    const result = await this.pool.query<{ unread_count: string }>(
      `SELECT COUNT(*) AS unread_count
         FROM messages m
         JOIN conversation_participants cp
           ON cp.conversation_id = m.conversation_id
          AND cp.user_id = $2
          AND cp.organization_id = m.organization_id
         LEFT JOIN messages rm
           ON rm.conversation_id = m.conversation_id AND rm.id = cp.last_read_message_id
        WHERE m.organization_id = $1
          AND m.conversation_id = $3
          AND m.sender_user_id <> $2
          AND (cp.last_read_message_id IS NULL
               OR (m.created_at, m.id) > (rm.created_at, rm.id))`,
      [organizationId, userId, conversationId],
    );
    return parseInt(result.rows[0]?.unread_count ?? '0', 10);
  }

  async markRead(
    organizationId: string,
    userId: string,
    conversationId: string,
    messageId: string,
  ): Promise<void> {
    await this.pool.query(
      `WITH target_msg AS (
         SELECT created_at, id FROM messages
          WHERE organization_id = $1
            AND conversation_id = $3
            AND id = $4
       )
       UPDATE conversation_participants cp
          SET last_read_message_id = $4
         FROM target_msg tm
        WHERE cp.organization_id = $1
          AND cp.user_id = $2
          AND cp.conversation_id = $3
          AND (cp.last_read_message_id IS NULL
               OR (tm.created_at, tm.id) > (
                 SELECT rm.created_at, rm.id FROM messages rm
                  WHERE rm.conversation_id = cp.conversation_id
                    AND rm.id = cp.last_read_message_id
               ))`,
      [organizationId, userId, conversationId, messageId],
    );
  }

  async getAuthorizedRecipients(
    organizationId: string,
    userId: string,
    role: string,
    contextType: ConversationContextType,
  ): Promise<readonly RecipientListItem[]> {
    let query: string;
    const values: unknown[] = [organizationId, userId];

    if (role === 'ADMIN' || role === 'MANAGER') {
      // Organization-wide operational authority: MANAGER mirrors ADMIN.
      // GENERAL recipients are all active same-org users except self; JOB and
      // CUSTOMER recipients are active same-org STAFF (the JOB recipient is
      // further constrained to the current assigned Staff by validateJobContext).
      query = `SELECT u.id, u.name, u.role, u.is_active
                 FROM users u
                WHERE u.organization_id = $1
                  AND u.id <> $2
                  AND ($3 = 'GENERAL' OR u.role = 'STAFF')
                  AND u.is_active = TRUE
                ORDER BY u.name ASC`;
      values.push(contextType);
    } else {
      // STAFF cannot create new conversations — return empty
      return [];
    }

    const result = await this.pool.query<RecipientRow>(query, values);
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      role: row.role,
      isActive: row.is_active,
    }));
  }

  async findAssignmentActivityById(
    organizationId: string,
    jobId: string,
    activityId: string,
  ): Promise<AssignmentActivityLookupRow | null> {
    return queryAssignmentActivityById(this.pool, organizationId, jobId, activityId);
  }

  async findLatestAssignmentActivityId(
    organizationId: string,
    jobId: string,
  ): Promise<string | null> {
    return queryLatestAssignmentActivityId(this.pool, organizationId, jobId);
  }
}

export class PostgresMessagingTransaction {
  constructor(private readonly client: Pick<PoolClient, 'query'>) {}

  async findConversationByIdForUpdate(
    organizationId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null> {
    const result = await this.client.query<ConversationRow>(
      `SELECT id, organization_id, direct_key, context_type, job_id,
              customer_id, title, created_at, updated_at
         FROM conversations
        WHERE organization_id = $1 AND id = $2
        FOR UPDATE`,
      [organizationId, conversationId],
    );
    return result.rows[0] ? mapConversation(result.rows[0]) : null;
  }

  async findJobAssigneeForUpdate(
    organizationId: string,
    jobId: string,
  ): Promise<{ status: string; assignedTo: string | null } | null> {
    const result = await this.client.query<{ status: string; assigned_to: string | null }>(
      `SELECT status, assigned_to
         FROM job_cards
        WHERE organization_id = $1 AND id = $2
        FOR UPDATE`,
      [organizationId, jobId],
    );
    return result.rows[0]
      ? { status: result.rows[0].status, assignedTo: result.rows[0].assigned_to }
      : null;
  }

  async findAssignmentActivityById(
    organizationId: string,
    jobId: string,
    activityId: string,
  ): Promise<AssignmentActivityLookupRow | null> {
    return queryAssignmentActivityById(this.client, organizationId, jobId, activityId);
  }

  async findLatestAssignmentActivityId(
    organizationId: string,
    jobId: string,
  ): Promise<string | null> {
    return queryLatestAssignmentActivityId(this.client, organizationId, jobId);
  }

  async findLatestMessageId(
    organizationId: string,
    conversationId: string,
  ): Promise<string | null> {
    const result = await this.client.query<{ id: string }>(
      `SELECT id
         FROM messages
        WHERE organization_id = $1 AND conversation_id = $2
        ORDER BY created_at DESC, id DESC
        LIMIT 1`,
      [organizationId, conversationId],
    );
    return result.rows[0]?.id ?? null;
  }

  async deleteParticipant(
    organizationId: string,
    conversationId: string,
    userId: string,
  ): Promise<boolean> {
    const result = await this.client.query(
      `DELETE FROM conversation_participants
        WHERE organization_id = $1 AND conversation_id = $2 AND user_id = $3`,
      [organizationId, conversationId, userId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async insertParticipantWithReadMarker(
    organizationId: string,
    conversationId: string,
    userId: string,
    lastReadMessageId: string | null,
  ): Promise<boolean> {
    const result = await this.client.query(
      `INSERT INTO conversation_participants
         (conversation_id, user_id, organization_id, last_read_message_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (conversation_id, user_id) DO NOTHING`,
      [conversationId, userId, organizationId, lastReadMessageId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async findActivityReceipt(
    organizationId: string,
    actorUserId: string,
    clientActionId: string,
    action: string,
  ): Promise<{ conversationId: string; details: Record<string, unknown> | null } | null> {
    const result = await this.client.query<{
      conversation_id: string; details: Record<string, unknown> | null;
    }>(
      `SELECT conversation_id, details
         FROM messaging_activity_logs
        WHERE organization_id = $1 AND actor_user_id = $2
          AND client_action_id = $3 AND action = $4`,
      [organizationId, actorUserId, clientActionId, action],
    );
    return result.rows[0]
      ? { conversationId: result.rows[0].conversation_id, details: result.rows[0].details }
      : null;
  }

  async findParticipantRoles(
    organizationId: string,
    conversationId: string,
  ): Promise<ReadonlyArray<{ userId: string; role: string }>> {
    const result = await this.client.query<{ user_id: string; role: string }>(
      `SELECT u.id AS user_id, u.role
         FROM conversation_participants cp
         JOIN users u
           ON u.organization_id = cp.organization_id AND u.id = cp.user_id
        WHERE cp.organization_id = $1 AND cp.conversation_id = $2`,
      [organizationId, conversationId],
    );
    return result.rows.map((row) => ({ userId: row.user_id, role: row.role }));
  }

  async findUserRole(
    organizationId: string,
    userId: string,
  ): Promise<string | null> {
    const result = await this.client.query<{ role: string }>(
      `SELECT role FROM users WHERE organization_id = $1 AND id = $2`,
      [organizationId, userId],
    );
    return result.rows[0]?.role ?? null;
  }

  async findConversationByDirectKey(
    organizationId: string,
    directKey: string,
  ): Promise<ConversationRecord | null> {
    const result = await this.client.query<ConversationRow>(
      `SELECT id, organization_id, direct_key, context_type, job_id,
              customer_id, title, created_at, updated_at
         FROM conversations
        WHERE organization_id = $1 AND direct_key = $2`,
      [organizationId, directKey],
    );
    return result.rows[0] ? mapConversation(result.rows[0]) : null;
  }

  async findConversationById(
    organizationId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null> {
    const result = await this.client.query<ConversationRow>(
      `SELECT id, organization_id, direct_key, context_type, job_id,
              customer_id, title, created_at, updated_at
         FROM conversations
        WHERE organization_id = $1 AND id = $2`,
      [organizationId, conversationId],
    );
    return result.rows[0] ? mapConversation(result.rows[0]) : null;
  }

  async findCanonicalJobConversation(
    organizationId: string,
    jobId: string,
  ): Promise<ConversationRecord | null> {
    const result = await this.client.query<ConversationRow>(
      `SELECT id, organization_id, direct_key, context_type, job_id,
              customer_id, title, created_at, updated_at
         FROM conversations
        WHERE organization_id = $1
          AND context_type = 'JOB'
          AND job_id = $2`,
      [organizationId, jobId],
    );
    return result.rows[0] ? mapConversation(result.rows[0]) : null;
  }

  async createConversation(
    organizationId: string,
    directKey: DirectKey,
    contextType: ConversationContextType,
    jobId: string | null,
    customerId: string | null,
    title: string | null,
  ): Promise<ConversationRecord> {
    const result = await this.client.query<ConversationRow>(
      `INSERT INTO conversations
         (organization_id, direct_key, context_type, job_id, customer_id, title)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (organization_id, direct_key) DO UPDATE SET updated_at = NOW()
       RETURNING id, organization_id, direct_key, context_type, job_id,
                 customer_id, title, created_at, updated_at`,
      [organizationId, directKey, contextType, jobId, customerId, title],
    );
    return mapConversation(result.rows[0]);
  }

  async createConversationIfNotExists(
    organizationId: string,
    directKey: DirectKey,
    contextType: ConversationContextType,
    jobId: string | null,
    customerId: string | null,
    title: string | null,
  ): Promise<{ conversation: ConversationRecord; inserted: boolean }> {
    // Target-less ON CONFLICT DO NOTHING: absorbs conflicts against ANY unique
    // index (the partial conversations_job_context_unique included), so a
    // concurrent canonical JOB create never surfaces a duplicate-key error.
    // A zero-row result therefore means "someone else's row won" and the
    // caller must reread by its own identity.
    const result = await this.client.query<ConversationRow>(
      `INSERT INTO conversations
         (organization_id, direct_key, context_type, job_id, customer_id, title)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT DO NOTHING
       RETURNING id, organization_id, direct_key, context_type, job_id,
                 customer_id, title, created_at, updated_at`,
      [organizationId, directKey, contextType, jobId, customerId, title],
    );
    if (result.rows.length === 0) {
      // Conflict: reread by canonical JOB identity when available, otherwise
      // by direct key — matching the identity used by the caller.
      const existing = contextType === 'JOB' && jobId
        ? await this.findCanonicalJobConversation(organizationId, jobId)
        : await this.findConversationByDirectKey(organizationId, directKey);
      return { conversation: existing as ConversationRecord, inserted: false };
    }
    return { conversation: mapConversation(result.rows[0]), inserted: true };
  }

  async findParticipantsWithUsers(
    organizationId: string,
    conversationId: string,
  ): Promise<readonly ConversationParticipantSummary[]> {
    const result = await this.client.query<{
      user_id: string;
      name: string;
      is_active: boolean;
      avatar_version: string | null;
    }>(
      `SELECT u.id AS user_id,
              u.name,
              u.is_active,
              (SELECT a.sha256 FROM user_avatars a WHERE a.organization_id = u.organization_id AND a.user_id = u.id) AS avatar_version
         FROM conversation_participants cp
         JOIN users u
           ON u.organization_id = cp.organization_id AND u.id = cp.user_id
        WHERE cp.organization_id = $1 AND cp.conversation_id = $2
        ORDER BY cp.created_at ASC, u.id ASC`,
      [organizationId, conversationId],
    );
    return result.rows.map((row) => ({
      userId: row.user_id,
      name: row.name,
      isActive: row.is_active,
      avatarVersion: row.avatar_version ?? null,
    }));
  }

  async findJobAuthorizedAudience(
    organizationId: string,
    conversationId: string,
    assignedTo: string,
  ): Promise<readonly string[]> {
    const result = await this.client.query<{ user_id: string }>(
      `SELECT cp.user_id
         FROM conversation_participants cp
         JOIN users u
           ON u.organization_id = cp.organization_id AND u.id = cp.user_id
        WHERE cp.organization_id = $1
          AND cp.conversation_id = $2
          AND (u.role <> 'STAFF' OR u.id = $3)`,
      [organizationId, conversationId, assignedTo],
    );
    return result.rows.map((row) => row.user_id);
  }

  async addParticipants(
    organizationId: string,
    conversationId: string,
    userIds: readonly string[],
  ): Promise<readonly ConversationParticipantRecord[]> {
    if (userIds.length === 0) return [];
    const values: unknown[] = [];
    const rows = userIds.map((userId, index) => {
      const offset = index * 3;
      values.push(conversationId, userId, organizationId);
      return `($${offset + 1}, $${offset + 2}, $${offset + 3})`;
    });
    const result = await this.client.query<ParticipantRow>(
      `INSERT INTO conversation_participants (conversation_id, user_id, organization_id)
       VALUES ${rows.join(', ')}
       ON CONFLICT (conversation_id, user_id) DO NOTHING
       RETURNING conversation_id, user_id, organization_id, last_read_message_id, created_at`,
      values,
    );
    return result.rows.map((row) => ({
      conversationId: row.conversation_id,
      userId: row.user_id,
      organizationId: row.organization_id,
      lastReadMessageId: row.last_read_message_id,
      createdAt: row.created_at,
    }));
  }

  async findAllParticipants(
    organizationId: string,
    conversationId: string,
  ): Promise<readonly ConversationParticipantRecord[]> {
    const result = await this.client.query<ParticipantRow>(
      `SELECT conversation_id, user_id, organization_id, last_read_message_id, created_at
         FROM conversation_participants
        WHERE organization_id = $1 AND conversation_id = $2`,
      [organizationId, conversationId],
    );
    return result.rows.map((row) => ({
      conversationId: row.conversation_id,
      userId: row.user_id,
      organizationId: row.organization_id,
      lastReadMessageId: row.last_read_message_id,
      createdAt: row.created_at,
    }));
  }

  async getUnreadCountByConversation(
    organizationId: string,
    userId: string,
    conversationId: string,
  ): Promise<number> {
    const result = await this.client.query<{ unread_count: string }>(
      `SELECT COUNT(*) AS unread_count
         FROM messages m
         JOIN conversation_participants cp
           ON cp.conversation_id = m.conversation_id
          AND cp.user_id = $2
          AND cp.organization_id = m.organization_id
         LEFT JOIN messages rm
           ON rm.conversation_id = m.conversation_id AND rm.id = cp.last_read_message_id
        WHERE m.organization_id = $1
          AND m.conversation_id = $3
          AND m.sender_user_id <> $2
          AND (cp.last_read_message_id IS NULL
               OR (m.created_at, m.id) > (rm.created_at, rm.id))`,
      [organizationId, userId, conversationId],
    );
    return parseInt(result.rows[0]?.unread_count ?? '0', 10);
  }

  async setConversationArchiveState(
    organizationId: string,
    conversationId: string,
    userId: string,
    archivedAt: Date | null,
  ): Promise<void> {
    if (archivedAt) {
      await this.client.query(
        `INSERT INTO conversation_user_states
           (organization_id, conversation_id, user_id, archived_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (organization_id, conversation_id, user_id)
         DO UPDATE SET archived_at = EXCLUDED.archived_at`,
        [organizationId, conversationId, userId, archivedAt],
      );
      return;
    }

    await this.client.query(
      `UPDATE conversation_user_states
          SET archived_at = NULL
        WHERE organization_id = $1
          AND conversation_id = $2
          AND user_id = $3`,
      [organizationId, conversationId, userId],
    );
  }

  async insertMessage(
    organizationId: string,
    conversationId: string,
    senderUserId: string,
    clientActionId: string,
    body: string,
  ): Promise<MessageRecord> {
    const result = await this.client.query<MessageRow>(
      `WITH ins AS (
         INSERT INTO messages (organization_id, conversation_id, sender_user_id, client_action_id, body)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (conversation_id, sender_user_id, client_action_id) DO NOTHING
         RETURNING id, conversation_id, organization_id, sender_user_id, client_action_id, body, created_at
       )
       SELECT ins.*, u.name AS sender_name
         FROM ins
         JOIN users u
           ON u.organization_id = ins.organization_id AND u.id = ins.sender_user_id`,
      [organizationId, conversationId, senderUserId, clientActionId, body],
    );
    const row = result.rows[0];
    if (!row) return null as unknown as MessageRecord;
    return mapMessage(row);
  }

  async clearConversationArchiveState(
    organizationId: string,
    conversationId: string,
    userIds: readonly string[],
  ): Promise<void> {
    if (userIds.length === 0) return;
    await this.client.query(
      `UPDATE conversation_user_states
          SET archived_at = NULL
        WHERE organization_id = $1
          AND conversation_id = $2
          AND (
            user_id = ANY($3::uuid[])
            OR EXISTS (
              SELECT 1
                FROM users u
               WHERE u.organization_id = $1
                 AND u.id = conversation_user_states.user_id
                 AND u.role IN ('ADMIN', 'MANAGER')
            )
          )`,
      [organizationId, conversationId, userIds],
    );
  }

  async insertActivity(
    organizationId: string,
    conversationId: string,
    actorUserId: string,
    action: MessagingActivityAction,
    clientActionId: string,
    details: Record<string, unknown> | null = null,
  ): Promise<MessagingActivityRecord> {
    const result = await this.client.query<MessagingActivityRow>(
      `INSERT INTO messaging_activity_logs
         (organization_id, conversation_id, actor_user_id, action, client_action_id, details)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (organization_id, actor_user_id, client_action_id, action) DO NOTHING
       RETURNING id, organization_id, conversation_id, actor_user_id, action, client_action_id, details, created_at`,
      [organizationId, conversationId, actorUserId, action, clientActionId, details],
    );
    const row = result.rows[0];
    if (!row) return null as unknown as MessagingActivityRecord;
    return mapActivity(row);
  }

  async markReadWithResult(
    organizationId: string,
    userId: string,
    conversationId: string,
    messageId: string,
  ): Promise<boolean> {
    const result = await this.client.query<{ updated: boolean }>(
      `WITH target_msg AS (
         SELECT created_at, id FROM messages
          WHERE organization_id = $1
            AND conversation_id = $3
            AND id = $4
       )
       UPDATE conversation_participants cp
          SET last_read_message_id = $4
         FROM target_msg tm
        WHERE cp.organization_id = $1
          AND cp.user_id = $2
          AND cp.conversation_id = $3
          AND (cp.last_read_message_id IS NULL
               OR (tm.created_at, tm.id) > (
                 SELECT rm.created_at, rm.id FROM messages rm
                  WHERE rm.conversation_id = cp.conversation_id
                    AND rm.id = cp.last_read_message_id
               ))
       RETURNING TRUE AS updated`,
      [organizationId, userId, conversationId, messageId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async appendRealtimeEvent(input: {
    organizationId: string;
    messagingActivityId: string;
    type: string;
    entityType: string;
    entityId: string;
    actorUserId: string | null;
    audienceRoles: readonly string[];
    audienceUserIds: readonly string[];
    resourceKeys: readonly string[];
    occurredAt: Date;
  }): Promise<bigint> {
    await acquireRealtimeOrderingLock(this.client, input.organizationId);
    const result = await this.client.query<{ id: string }>(
      `INSERT INTO realtime_events
        (organization_id, messaging_activity_id, event_type, entity_type,
         entity_id, actor_user_id, audience_roles, audience_user_ids,
         resource_keys, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [
        input.organizationId,
        input.messagingActivityId,
        input.type,
        input.entityType,
        input.entityId,
        input.actorUserId,
        input.audienceRoles,
        input.audienceUserIds,
        input.resourceKeys,
        input.occurredAt,
      ],
    );
    return BigInt(result.rows[0]!.id);
  }

  async appendNotifications(input: {
    organizationId: string;
    sourceRealtimeEventId: bigint;
    createdAt: Date;
    drafts: readonly {
      recipientUserId: string;
      kind: string;
      entityType: string;
      entityId: string;
    }[];
  }): Promise<string[]> {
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
      return `($${offset + 1}::uuid, $${offset + 2}::uuid, $${offset + 3}::bigint, $${offset + 4}::text,
        $${offset + 5}::text, $${offset + 6}::uuid, $${offset + 7}::timestamptz)`;
    });
    const result = await this.client.query<{ id: string }>(
      `INSERT INTO in_app_notifications
        (organization_id, recipient_user_id, source_realtime_event_id, kind,
         entity_type, entity_id, created_at)
       SELECT d.organization_id, d.recipient_user_id, d.source_realtime_event_id, d.kind,
              d.entity_type, d.entity_id, d.created_at
         FROM (VALUES ${rows.join(', ')})
           AS d(organization_id, recipient_user_id, source_realtime_event_id, kind,
                entity_type, entity_id, created_at)
         JOIN users recipient
           ON recipient.organization_id = d.organization_id
          AND recipient.id = d.recipient_user_id
          AND recipient.is_active = TRUE
       ON CONFLICT (recipient_user_id, source_realtime_event_id) DO NOTHING
       RETURNING id`,
      values,
    );
    return result.rows.map((row) => row.id);
  }

  async appendWebPushDeliveries(input: {
    organizationId: string;
    notificationIds: readonly string[];
    at: Date;
  }): Promise<void> {
    if (input.notificationIds.length === 0) return;
    await this.client.query(
      `INSERT INTO web_push_deliveries
         (organization_id, notification_id, subscription_id,
          next_attempt_at, created_at, updated_at)
       SELECT notification.organization_id,
              notification.id,
              subscription.id,
              $3,
              $3,
              $3
         FROM in_app_notifications notification
         JOIN web_push_subscriptions subscription
           ON subscription.organization_id = notification.organization_id
          AND subscription.recipient_user_id = notification.recipient_user_id
          AND subscription.disabled_at IS NULL
          AND (
            subscription.expiration_time IS NULL
            OR subscription.expiration_time > $3
          )
         JOIN users recipient
           ON recipient.organization_id = subscription.organization_id
          AND recipient.id = subscription.recipient_user_id
          AND recipient.is_active = TRUE
         JOIN sessions session_record
           ON session_record.user_id = subscription.recipient_user_id
          AND session_record.id = subscription.session_id
          AND session_record.revoked_at IS NULL
          AND session_record.expires_at > $3
        WHERE notification.organization_id = $1
          AND notification.id = ANY($2::uuid[])
          AND notification.read_at IS NULL
       ON CONFLICT (notification_id, subscription_id) DO NOTHING`,
      [input.organizationId, input.notificationIds, input.at],
    );
  }

  async updateConversationTimestamp(conversationId: string): Promise<void> {
    await this.client.query(
      `UPDATE conversations SET updated_at = NOW() WHERE id = $1`,
      [conversationId],
    );
  }
}

export interface MessagingTransactionManager {
  run<T>(fn: (tx: PostgresMessagingTransaction) => Promise<T>): Promise<T>;
}
