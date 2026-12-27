import { Id } from '@sernus/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';

import { BookingDetailScreen } from '@/screens/booking-detail';

export default function BookingDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const parsed = Id.safeParse(id);
  return parsed.success ? <BookingDetailScreen id={parsed.data} /> : <Redirect href="/bookings" />;
}
