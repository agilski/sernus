import { Id } from '@sernus/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';

import { EditRequestScreen } from '@/screens/request-quote';

export default function EditRequestRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const parsed = Id.safeParse(id);
  return parsed.success ? <EditRequestScreen id={parsed.data} /> : <Redirect href="/bookings" />;
}
