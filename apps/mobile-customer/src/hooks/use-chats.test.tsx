import { apiError, mockApi } from '@sernus/api-mocks';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { chatKeys } from '@/utils/query-keys';
import { tokens } from '@/utils/session';
import { aChatMessage, aChatSummary, aChatThread, aMessagePage, fromSiti, ORG_ID, THREAD_ID } from '@/utils/test-chat';
import { createTestWrapper, testQueryClient } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { useChatMessages, useChatTabDot, useChatThreads, useChatUnread, useMarkChatRead, useOpenChat, useSendMessage } from './use-chats';

beforeEach(() => tokens.write({ accessToken: 'a1', refreshToken: 'r1' }));
afterEach(() => tokens.clear());

describe('useChatThreads', () => {
  it('lists the threads a page at a time', async () => {
    const asked: Record<string, string>[] = [];
    const [a, b] = [aChatSummary({ id: '0190a000-0000-7000-8000-0000000000a1' }), aChatSummary({ id: '0190a000-0000-7000-8000-0000000000a2' })];
    server.use(
      mockApi.get('/chats', ({ query }) => {
        const q = Object.fromEntries(query);
        asked.push(q);
        return q.cursor ? { items: [b], nextCursor: null } : { items: [a], nextCursor: 'next' };
      }),
    );
    const { result } = await renderHook(() => useChatThreads(), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current.items.map((t) => t.id)).toEqual([a.id]));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.items.map((t) => t.id)).toEqual([a.id, b.id]));
    expect(asked).toEqual([{}, { cursor: 'next' }]);
  });
});

describe('useChatUnread', () => {
  it('says how many threads have unread messages', async () => {
    server.use(mockApi.get('/chats/unread', { threads: 2 }));
    const { result } = await renderHook(() => useChatUnread(), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current.data).toEqual({ threads: 2 }));
  });
});

describe('useChatTabDot', () => {
  it('shows while a thread has unread messages', async () => {
    server.use(mockApi.get('/chats/unread', { threads: 1 }));
    const { result } = await renderHook(() => useChatTabDot(), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('stays off with nothing unread', async () => {
    server.use(mockApi.get('/chats/unread', { threads: 0 }));
    const { result } = await renderHook(() => useChatTabDot(), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('asks nothing for a guest', async () => {
    await tokens.clear();
    let asked = false;
    server.use(
      mockApi.get('/chats/unread', () => {
        asked = true;
        return { threads: 3 };
      }),
    );
    const { result } = await renderHook(() => useChatTabDot(), { wrapper: createTestWrapper() });
    expect(result.current).toBe(false);
    expect(asked).toBe(false);
  });
});

describe('useChatMessages', () => {
  it('loads the newest page, then older ones before the oldest loaded, oldest first', async () => {
    const [a, b, c] = [aChatMessage(), fromSiti(), aChatMessage()];
    const asked: Record<string, string>[] = [];
    server.use(
      mockApi.get('/chats/{id}/messages', ({ query }) => {
        const q = Object.fromEntries(query);
        asked.push(q);
        return q.before ? aMessagePage([a]) : aMessagePage([b, c], true);
      }),
    );
    const { result } = await renderHook(() => useChatMessages(THREAD_ID), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current.messages.map((m) => m.id)).toEqual([b.id, c.id]));
    expect(result.current.hasNextPage).toBe(true);
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.messages.map((m) => m.id)).toEqual([a.id, b.id, c.id]));
    expect(result.current.hasNextPage).toBe(false);
    expect(asked).toEqual([{}, { before: b.id }]);
  });
});

describe('useSendMessage', () => {
  it('sends with the key it is given and adds the message to the thread', async () => {
    const qc = testQueryClient();
    const first = fromSiti();
    qc.setQueryData(chatKeys.messages(THREAD_ID), { pages: [aMessagePage([first])], pageParams: [undefined] });
    const sent = aChatMessage({ body: 'Thanks' });
    let seen: { key: string | null; body: unknown } | null = null;
    server.use(
      mockApi.post('/chats/{id}/messages', async ({ request, body }) => {
        seen = { key: request.headers.get('Idempotency-Key'), body: await body() };
        return sent;
      }),
    );
    const { result } = await renderHook(() => useSendMessage(THREAD_ID), { wrapper: createTestWrapper(qc) });
    await act(() => result.current.mutateAsync({ body: { kind: 'text', body: 'Thanks', confirmContact: false }, key: 'k1' }));
    expect(seen).toEqual({ key: 'k1', body: { kind: 'text', body: 'Thanks', confirmContact: false } });
    const data = qc.getQueryData<{ pages: { items: { id: string }[] }[] }>(chatKeys.messages(THREAD_ID));
    expect(data?.pages[0]?.items.map((m) => m.id)).toEqual([first.id, sent.id]);
  });

  it('passes the contact-details refusal on', async () => {
    server.use(mockApi.post('/chats/{id}/messages', () => apiError(422, 'CONTACT_DETAILS')));
    const { result } = await renderHook(() => useSendMessage(THREAD_ID), { wrapper: createTestWrapper() });
    await expect(result.current.mutateAsync({ body: { kind: 'text', body: '0812 3456 7890', confirmContact: false }, key: 'k2' })).rejects.toMatchObject({ code: 'CONTACT_DETAILS' });
  });
});

describe('useMarkChatRead', () => {
  it('marks the thread read up to a message, then refreshes the list and the tab dot', async () => {
    const qc = testQueryClient();
    qc.setQueryData(chatKeys.unread, { threads: 1 });
    let body: unknown = null;
    server.use(
      mockApi.post('/chats/{id}/read', async ({ body: read }) => {
        body = await read();
        return undefined;
      }),
      mockApi.get('/chats/unread', { threads: 0 }),
    );
    const { result } = await renderHook(() => useMarkChatRead(THREAD_ID), { wrapper: createTestWrapper(qc) });
    await act(() => result.current.mutateAsync('0190a000-0000-7000-8000-0000000000f9'));
    expect(body).toEqual({ messageId: '0190a000-0000-7000-8000-0000000000f9' });
    expect(qc.getQueryState(chatKeys.unread)?.isInvalidated).toBe(true);
  });
});

describe('useOpenChat', () => {
  it('opens the thread with a business and keeps it for the thread screen', async () => {
    const qc = testQueryClient();
    const thread = aChatThread();
    let body: unknown = null;
    server.use(
      mockApi.post('/chats', async ({ body: sent }) => {
        body = await sent();
        return thread;
      }),
    );
    const { result } = await renderHook(() => useOpenChat(), { wrapper: createTestWrapper(qc) });
    await act(() => result.current.mutateAsync(ORG_ID));
    expect(body).toEqual({ orgId: ORG_ID });
    expect(qc.getQueryData(chatKeys.thread(THREAD_ID))).toEqual(thread);
  });
});
