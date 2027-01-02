import { Id } from '@sernus/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';

import { LiveMapScreen } from '@/screens/live-map';

export default function LiveMapRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const parsed = Id.safeParse(id);
  return parsed.success ? <LiveMapScreen id={parsed.data} /> : <Redirect href="/bookings" />;
}
