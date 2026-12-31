import { Id } from '@sernus/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';

import { ChatThreadScreen } from '@/screens/chat-thread';

export default function ChatThreadRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const parsed = Id.safeParse(id);
  return parsed.success ? <ChatThreadScreen id={parsed.data} /> : <Redirect href="/chat" />;
}
