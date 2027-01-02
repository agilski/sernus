import { useAuth } from '@sernus/mobile-core';
import type { ChatThread, SendMessageRequest } from '@sernus/contracts';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { addMessage, messagesOf, type MessagePages } from '@/utils/chat';
import { chatKeys } from '@/utils/query-keys';

import { useUploadPhoto } from './use-booking';

/** C07 Chats: the customer's threads, latest activity first, a page at a time. */
export function useChatThreads({ enabled = true }: { enabled?: boolean } = {}) {
  const query = useInfiniteQuery({
    queryKey: chatKeys.list,
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => unwrap(await api.GET('/chats', { params: { query: pageParam ? { cursor: pageParam } : {} } })),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  return { ...query, items: query.data?.pages.flatMap((p) => p.items) ?? [] };
}

/** How many threads have unread messages: the Chat tab's dot. */
export function useChatUnread({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: chatKeys.unread, enabled, queryFn: async () => unwrap(await api.GET('/chats/unread')) });
}

/** The Chat tab's dot: logged in, with at least one thread holding unread messages. */
export function useChatTabDot(): boolean {
  const { status } = useAuth();
  const unread = useChatUnread({ enabled: status === 'signedIn' });
  return status === 'signedIn' && (unread.data?.threads ?? 0) > 0;
}

/** One thread: the provider, the open booking and the operator in it now. */
export function useChatThread(id: string) {
  return useQuery({ queryKey: chatKeys.thread(id), queryFn: async () => unwrap(await api.GET('/chats/{id}', { params: { path: { id } } })) });
}

/** A thread's messages, oldest first: the newest page first, then older pages before the oldest loaded. */
export function useChatMessages(id: string) {
  const query = useInfiniteQuery({
    queryKey: chatKeys.messages(id),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => unwrap(await api.GET('/chats/{id}/messages', { params: { path: { id }, query: pageParam ? { before: pageParam } : {} } })),
    getNextPageParam: (last) => (last.hasMore ? last.items[0]?.id : undefined),
  });
  return { ...query, messages: messagesOf(query.data) };
}

/** Ask a question (provider profile) or Message (booking): the thread with that business, made the first time. */
export function useOpenChat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (orgId: string) => unwrap(await api.POST('/chats', { body: { orgId } })),
    onSuccess: (thread: ChatThread) => queryClient.setQueryData(chatKeys.thread(thread.id), thread),
  });
}

/**
 * Send a message. `key` is made once per message the customer means to send, so a retry after a
 * dropped connection gets the same message back instead of a second one.
 */
export function useSendMessage(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ body, key }: { body: SendMessageRequest; key: string }) =>
      unwrap(await api.POST('/chats/{id}/messages', { params: { path: { id } }, body, headers: { 'Idempotency-Key': key } })),
    onSuccess: (message) => {
      queryClient.setQueryData<MessagePages>(chatKeys.messages(id), (data) => addMessage(data, message));
      void queryClient.invalidateQueries({ queryKey: chatKeys.list });
    },
  });
}

/**
 * C06 Request changes (owner decided 2027-02-16): a message to the business in the customer's chat with
 * it (made the first time). Resolves with the thread, to open it. `key` as in useSendMessage.
 */
export function useMessageProvider() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ orgId, body, key }: { orgId: string; body: SendMessageRequest; key: string }) => {
      const thread: ChatThread = unwrap(await api.POST('/chats', { body: { orgId } }));
      queryClient.setQueryData(chatKeys.thread(thread.id), thread);
      unwrap(await api.POST('/chats/{id}/messages', { params: { path: { id: thread.id } }, body, headers: { 'Idempotency-Key': key } }));
      return thread;
    },
    onSuccess: (thread) => Promise.all([queryClient.invalidateQueries({ queryKey: chatKeys.messages(thread.id) }), queryClient.invalidateQueries({ queryKey: chatKeys.list })]),
  });
}

/** The reader's own read mark (nobody else sees it); then the list's counts and the tab dot follow. */
export function useMarkChatRead(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (messageId: string) => unwrap(await api.POST('/chats/{id}/read', { params: { path: { id } }, body: { messageId } })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.list });
      void queryClient.invalidateQueries({ queryKey: chatKeys.unread });
    },
  });
}

/** A chat photo: uploaded and cleaned before the message goes. */
export const useUploadChatPhoto = (options: { pollMs?: number } = {}) => useUploadPhoto('chat_photo', options);
