import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  archiveConversation,
  listConversations,
  unarchiveConversation,
} from '../src/services/messaging-api';

afterEach(() => vi.unstubAllGlobals());

function jsonResponse(data: unknown): Response {
  return { ok: true, status: 200, json: async () => data } as unknown as Response;
}

describe('Messaging archive API', () => {
  it('requests the archived view from the server before pagination', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ items: [], nextCursor: null }));
    vi.stubGlobal('fetch', fetchMock);

    await listConversations('archived');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/messaging/conversations?limit=20&view=archived',
      { credentials: 'include' },
    );
  });

  it('uses explicit per-conversation archive and unarchive commands', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    vi.stubGlobal('fetch', fetchMock);

    await archiveConversation('conv/1');
    await unarchiveConversation('conv/1');

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/messaging/conversations/conv%2F1/archive',
      { method: 'POST', credentials: 'include' },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/messaging/conversations/conv%2F1/unarchive',
      { method: 'POST', credentials: 'include' },
    );
  });

  it('tolerates missing avatarVersion on participants and preserves present values', async () => {
    const sha = 'b'.repeat(64);
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        items: [
          {
            id: 'conv-1',
            directKey: 'u1:u2:GENERAL',
            contextType: 'GENERAL',
            jobId: null,
            jobTitle: null,
            customerId: null,
            customerName: null,
            title: null,
            participantName: 'Ayşe',
            participantId: 'u2',
            participantIsActive: true,
            participants: [
              { userId: 'u1', name: 'Admin', isActive: true },
              { userId: 'u2', name: 'Ayşe', isActive: true, avatarVersion: sha },
              { userId: 'u3', name: 'Mehmet', isActive: true, avatarVersion: null },
            ],
            unreadCount: 0,
            lastActivityAt: '2026-12-08T10:00:00.000Z',
            updatedAt: '2026-12-08T10:00:00.000Z',
          },
        ],
        nextCursor: null,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const page = await listConversations();
    expect(page.items[0]!.participants).toEqual([
      { userId: 'u1', name: 'Admin', isActive: true, avatarVersion: null },
      { userId: 'u2', name: 'Ayşe', isActive: true, avatarVersion: sha },
      { userId: 'u3', name: 'Mehmet', isActive: true, avatarVersion: null },
    ]);
  });
});
