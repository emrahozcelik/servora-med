import { ApiError, boolean, items, json, nullableString, number, object, request, string } from './api';

export type Conversation = {
  id: string;
  directKey: string;
  contextType: 'GENERAL' | 'JOB' | 'CUSTOMER';
  jobId: string | null;
  jobTitle: string | null;
  customerId: string | null;
  customerName: string | null;
  title: string | null;
  participantName: string;
  participantId: string;
  participantIsActive: boolean;
  participants: readonly ConversationParticipantSummary[];
  unreadCount: number;
  lastActivityAt: string;
  updatedAt: string;
};

export type ConversationParticipantSummary = {
  userId: string;
  name: string;
  isActive: boolean;
  avatarVersion: string | null;
};

export type Recipient = {
  id: string;
  name: string;
  role: string;
  isActive: boolean;
};

export type Message = {
  id: string;
  conversationId: string;
  organizationId: string;
  senderUserId: string;
  senderName: string;
  clientActionId: string;
  body: string;
  createdAt: string;
  isDuplicate?: boolean;
};

export type MessagePage = {
  items: Message[];
  nextCursor: string | null;
};

export type ConversationListPage = {
  items: Conversation[];
  nextCursor: string | null;
};

export type ConversationListView = 'active' | 'archived';

function parseConversation(value: unknown): Conversation {
  const v = object(value);
  return {
    id: string(v.id, 'id'),
    directKey: string(v.directKey, 'directKey'),
    contextType: string(v.contextType, 'contextType') as 'GENERAL' | 'JOB' | 'CUSTOMER',
    jobId: nullableString(v.jobId, 'jobId'),
    jobTitle: nullableString(v.jobTitle, 'jobTitle'),
    customerId: nullableString(v.customerId, 'customerId'),
    customerName: nullableString(v.customerName, 'customerName'),
    title: nullableString(v.title, 'title'),
    participantName: string(v.participantName, 'participantName'),
    participantId: string(v.participantId, 'participantId'),
    participantIsActive: v.participantIsActive === true,
    participants: Array.isArray(v.participants)
      ? v.participants.map((entry: unknown) => {
          const p = object(entry);
          return {
            userId: string(p.userId, 'userId'),
            name: string(p.name, 'name'),
            isActive: p.isActive === true,
            avatarVersion: p.avatarVersion === undefined ? null : nullableString(p.avatarVersion, 'avatarVersion'),
          };
        })
      : [],
    unreadCount: number(v.unreadCount, 'unreadCount'),
    lastActivityAt: string(v.lastActivityAt, 'lastActivityAt'),
    updatedAt: string(v.updatedAt, 'updatedAt'),
  };
}

function parseRecipient(value: unknown): Recipient {
  const v = object(value);
  return {
    id: string(v.id, 'id'),
    name: string(v.name, 'name'),
    role: string(v.role, 'role'),
    isActive: v.isActive === true,
  };
}

function parseMessage(value: unknown): Message {
  const v = object(value);
  return {
    id: string(v.id, 'id'),
    conversationId: string(v.conversationId, 'conversationId'),
    organizationId: string(v.organizationId, 'organizationId'),
    senderUserId: string(v.senderUserId, 'senderUserId'),
    senderName: string(v.senderName, 'senderName'),
    clientActionId: string(v.clientActionId, 'clientActionId'),
    body: string(v.body, 'body'),
    createdAt: string(v.createdAt, 'createdAt'),
    isDuplicate: v.isDuplicate === true || undefined,
  };
}

export async function listConversations(
  view: ConversationListView = 'active',
  cursor?: string | null,
): Promise<ConversationListPage> {
  const params = new URLSearchParams({ limit: '20' });
  params.set('view', view);
  if (cursor) params.set('cursor', cursor);
  const data = object(await request(`/api/messaging/conversations?${params}`));
  const list = data.items;
  if (!Array.isArray(list)) throw new ApiError(0, 'INVALID_RESPONSE', 'Geçersiz liste yanıtı.');
  return {
    items: list.map(parseConversation),
    nextCursor: typeof data.nextCursor === 'string' ? data.nextCursor : null,
  };
}

export async function archiveConversation(conversationId: string): Promise<void> {
  await request(
    `/api/messaging/conversations/${encodeURIComponent(conversationId)}/archive`,
    { method: 'POST' },
  );
}

export async function unarchiveConversation(conversationId: string): Promise<void> {
  await request(
    `/api/messaging/conversations/${encodeURIComponent(conversationId)}/unarchive`,
    { method: 'POST' },
  );
}

export async function listRecipients(contextType: 'GENERAL' | 'CUSTOMER'): Promise<Recipient[]> {
  const data = object(await request(`/api/messaging/recipients?contextType=${contextType}`));
  const list = data.items;
  if (!Array.isArray(list)) throw new ApiError(0, 'INVALID_RESPONSE', 'Geçersiz liste yanıtı.');
  return list.map(parseRecipient);
}

export type CreateConversationInput = {
  contextType: 'GENERAL' | 'JOB' | 'CUSTOMER';
  jobId?: string | null;
  customerId?: string | null;
  title?: string | null;
  /** Explicit initial participants. The creator is always added by the server. */
  participantUserIds: string[];
};

export async function createOrGetConversation(input: CreateConversationInput): Promise<Conversation> {
  const body: Record<string, unknown> = {
    contextType: input.contextType,
    participantUserIds: input.participantUserIds,
  };
  if (input.jobId) body.jobId = input.jobId;
  if (input.customerId) body.customerId = input.customerId;
  if (input.title) body.title = input.title;
  const data = await request('/api/messaging/conversations', json('POST', body));
  return parseConversation(data);
}

export type AssigneeSyncHint = Readonly<{
  transitionId: string;
  previousAssignee: { id: string; name: string } | null;
  newAssignee: { id: string; name: string };
}>;

export type JobConversationLookup = Conversation & {
  assigneeSync: AssigneeSyncHint | null;
};

function parseAssigneeSyncParticipant(
  value: unknown,
  field: string,
): { id: string; name: string } {
  const v = object(value);
  return {
    id: string(v.id, `${field}.id`),
    name: string(v.name, `${field}.name`),
  };
}

function parseAssigneeSyncHint(value: unknown): AssigneeSyncHint | null {
  if (value === null || value === undefined) return null;
  const v = object(value);
  return {
    transitionId: string(v.transitionId, 'assigneeSync.transitionId'),
    previousAssignee: v.previousAssignee === null
      ? null
      : parseAssigneeSyncParticipant(v.previousAssignee, 'assigneeSync.previousAssignee'),
    newAssignee: parseAssigneeSyncParticipant(v.newAssignee, 'assigneeSync.newAssignee'),
  };
}

/**
 * Exact authorized lookup of the canonical JOB conversation for the caller.
 * Returns the conversation only when the caller is authorized with current Job
 * resource authorization, together with any pending `assigneeSync` hint for
 * management. Every denied/no-conversation case returns null.
 */
export async function getJobConversation(jobId: string): Promise<JobConversationLookup | null> {
  try {
    const data = await request(
      `/api/messaging/conversations/job/${encodeURIComponent(jobId)}`,
    );
    const v = object(data);
    return {
      ...parseConversation(v),
      assigneeSync: parseAssigneeSyncHint(v.assigneeSync),
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function listMessages(
  conversationId: string,
  cursor?: string | null,
): Promise<MessagePage> {
  const params = new URLSearchParams({ limit: '50' });
  if (cursor) params.set('cursor', cursor);
  const data = object(await request(`/api/messaging/conversations/${conversationId}/messages?${params}`));
  const list = data.items;
  if (!Array.isArray(list)) throw new ApiError(0, 'INVALID_RESPONSE', 'Geçersiz liste yanıtı.');
  return {
    items: list.map(parseMessage),
    nextCursor: typeof data.nextCursor === 'string' ? data.nextCursor : null,
  };
}

export async function sendMessage(
  conversationId: string,
  body: string,
  clientActionId: string,
): Promise<Message> {
  const data = await request(
    `/api/messaging/conversations/${conversationId}/messages`,
    json('POST', { body, clientActionId }),
  );
  return parseMessage(data);
}

export async function markRead(conversationId: string, messageId: string): Promise<void> {
  await request(
    `/api/messaging/conversations/${conversationId}/read`,
    json('PATCH', { messageId }),
  );
}

export async function getUnreadCount(): Promise<number> {
  const data = object(await request('/api/messaging/unread-count'));
  const value = number(data.unreadCount, 'unreadCount');
  return Math.max(0, Math.floor(value));
}

export type JobAssigneeSyncResult = {
  conversationId: string;
  synced: true;
  changed: boolean;
};

export async function jobAssigneeSync(
  conversationId: string,
  input: { clientActionId: string; assignmentTransitionId: string },
): Promise<JobAssigneeSyncResult> {
  const data = object(await request(
    `/api/messaging/conversations/${encodeURIComponent(conversationId)}/job-assignee-sync`,
    json('POST', input),
  ));
  return {
    conversationId: string(data.conversationId, 'conversationId'),
    synced: true,
    changed: boolean(data.changed, 'changed'),
  };
}
