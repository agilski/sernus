import { Id } from '@sernus/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';

import { PaymentScreenView } from '@/screens/payment';

export default function PaymentRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const parsed = Id.safeParse(id);
  return parsed.success ? <PaymentScreenView id={parsed.data} /> : <Redirect href="/bookings" />;
}
