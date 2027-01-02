import { Id } from '@sernus/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';

import { QuoteDetailScreen } from '@/screens/quote-detail';

export default function QuoteRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const parsed = Id.safeParse(id);
  return parsed.success ? <QuoteDetailScreen id={parsed.data} /> : <Redirect href="/bookings" />;
}
