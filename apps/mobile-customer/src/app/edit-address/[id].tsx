import { Id } from '@sernus/contracts';
import { useLocalSearchParams } from 'expo-router';

import { EditAddressScreen } from '@/screens/edit-address';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const parsed = Id.safeParse(id);
  // A broken link finds no address, so the screen says it isn't saved any more.
  return <EditAddressScreen id={parsed.success ? parsed.data : ''} />;
}
