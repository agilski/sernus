import { describe, expect, it } from 'vitest';
import { CHAT_TEXT_MAX, ChatMessagesQuery, ChatThread, ChatThreadSummary, ChatThreadsQuery, ChatUnread, MarkChatReadRequest, OpenChatRequest, SendMessageRequest } from './chat.js';

const ID = '0190a000-0000-7000-8000-000000000001';

describe('chat requests', () => {
  it('a text message is trimmed, not empty and at most CHAT_TEXT_MAX characters', () => {
    expect(SendMessageRequest.parse({ kind: 'text', body: '  Halo, besok jam 9?  ' })).toEqual({ kind: 'text', body: 'Halo, besok jam 9?', confirmContact: false });
    expect(SendMessageRequest.safeParse({ kind: 'text', body: '   ' }).success).toBe(false);
    expect(SendMessageRequest.safeParse({ kind: 'text', body: 'a'.repeat(CHAT_TEXT_MAX + 1) }).success).toBe(false);
    expect(SendMessageRequest.safeParse({ kind: 'text', body: 'a'.repeat(CHAT_TEXT_MAX) }).success).toBe(true);
  });

  it('a photo names its upload; a caption is optional and blank means none', () => {
    expect(SendMessageRequest.parse({ kind: 'photo', mediaId: ID })).toEqual({ kind: 'photo', mediaId: ID, body: null, confirmContact: false });
    expect(SendMessageRequest.parse({ kind: 'photo', mediaId: ID, body: '  ' })).toMatchObject({ body: null });
    expect(SendMessageRequest.safeParse({ kind: 'photo' }).success).toBe(false);
  });

  it('apps may only send text and photos', () => {
    expect(SendMessageRequest.safeParse({ kind: 'status', body: 'x' }).success).toBe(false);
    expect(SendMessageRequest.safeParse({ kind: 'text', body: 'x', extra: 1 }).success).toBe(false);
  });

  it('Ask a question names the business', () => {
    expect(OpenChatRequest.safeParse({ orgId: ID }).success).toBe(true);
    expect(OpenChatRequest.safeParse({}).success).toBe(false);
  });

  it('messages page before or after one message, not both; 50 at most', () => {
    expect(ChatMessagesQuery.parse({})).toEqual({ limit: 50 });
    expect(ChatMessagesQuery.parse({ before: ID, limit: '10' })).toEqual({ before: ID, limit: 10 });
    expect(ChatMessagesQuery.safeParse({ before: ID, after: ID }).success).toBe(false);
    expect(ChatMessagesQuery.safeParse({ limit: 51 }).success).toBe(false);
    expect(ChatThreadsQuery.parse({})).toEqual({ limit: 20 });
  });

  it('marking a chat read names the last message read', () => {
    expect(MarkChatReadRequest.parse({ messageId: '0190a000-0000-7000-8000-0000000000f1' })).toEqual({ messageId: '0190a000-0000-7000-8000-0000000000f1' });
    expect(MarkChatReadRequest.safeParse({}).success).toBe(false);
    expect(MarkChatReadRequest.safeParse({ messageId: 'x' }).success).toBe(false);
  });
});

describe('chat responses (15.6)', () => {
  it('a list row carries its own unread count and who wrote the last message', () => {
    const row = {
      id: '0190a000-0000-7000-8000-0000000000c1',
      orgId: '0190a000-0000-7000-8000-0000000000aa',
      provider: { name: 'Dingin AC' },
      customer: { userId: '0190a000-0000-7000-8000-000000000c01', name: 'Ani' },
      lastMessage: { id: '0190a000-0000-7000-8000-0000000000f1', kind: 'text', body: 'On the way', senderId: '0190a000-0000-7000-8000-000000000d02', senderName: 'Rudi Alamsyah', senderRole: 'operator', sentAt: '2026-12-20T01:00:00.000Z' },
      unreadCount: 2,
    };
    expect(ChatThreadSummary.parse(row)).toEqual(row);
    expect(ChatThreadSummary.safeParse({ ...row, unreadCount: -1 }).success).toBe(false);
  });

  it('a thread names the operators in it now; the unread summary counts threads', () => {
    const thread = {
      id: '0190a000-0000-7000-8000-0000000000c1',
      orgId: '0190a000-0000-7000-8000-0000000000aa',
      provider: { name: 'Dingin AC' },
      customer: { userId: '0190a000-0000-7000-8000-000000000c01', name: 'Ani' },
      canSend: true,
      readUntil: null,
      openBooking: null,
      operators: [{ userId: '0190a000-0000-7000-8000-000000000d02', name: 'Rudi Alamsyah' }],
    };
    expect(ChatThread.parse(thread)).toEqual(thread);
    expect(ChatUnread.parse({ threads: 3 })).toEqual({ threads: 3 });
  });
});

