import { Id } from '@sernus/contracts';
import { useLocalSearchParams } from 'expo-router';

import { ProviderRoute } from '@/components/provider-route';
import { BookScreen } from '@/screens/book';

/** Book Now for provider `id`; `serviceId` is the service row tapped on the profile (ignored if not an id). */
function Book({ id }: { id: string }) {
  const { serviceId } = useLocalSearchParams<{ serviceId?: string }>();
  return <BookScreen providerId={id} serviceId={Id.safeParse(serviceId).data} />;
}

export default function BookRoute() {
  return <ProviderRoute screen={Book} />;
}
