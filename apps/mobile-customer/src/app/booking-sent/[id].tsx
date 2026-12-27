import { Id } from '@sernus/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';

import { BookingSentScreen } from '@/screens/booking-sent';

export default function BookingSentRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const parsed = Id.safeParse(id);
  return parsed.success ? <BookingSentScreen id={parsed.data} /> : <Redirect href="/bookings" />;
}
