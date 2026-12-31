import { useRouter } from 'expo-router';

import { useOpenChat } from './use-chats';

/**
 * Ask a question, Chat, Message: opens the thread with the business (made the first time) and goes
 * to it. `failed` is true after a try that didn't work, for the screen's banner.
 */
export function useStartChat() {
  const router = useRouter();
  const open = useOpenChat();
  return {
    start: (orgId: string) => {
      if (open.isPending) return;
      open.mutate(orgId, { onSuccess: (thread) => router.push({ pathname: '/chat/[id]', params: { id: thread.id } }) });
    },
    pending: open.isPending,
    failed: open.isError,
  };
}
