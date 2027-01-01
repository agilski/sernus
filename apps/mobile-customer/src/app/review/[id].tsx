import { Id } from '@sernus/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';

import { ReviewScreen } from '@/screens/review';

export default function ReviewRoute() {
  const { id, delete: del } = useLocalSearchParams<{ id: string; delete?: string }>();
  const parsed = Id.safeParse(id);
  return parsed.success ? <ReviewScreen id={parsed.data} startDeleting={del === '1'} /> : <Redirect href="/bookings" />;
}
