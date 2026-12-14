import { describe, expect, it } from 'vitest';
import { CHAT_TEXT_MAX, ChatMessagesQuery, ChatThreadsQuery, OpenChatRequest, SendMessageRequest } from './chat.js';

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
});
