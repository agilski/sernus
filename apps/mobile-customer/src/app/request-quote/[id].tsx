import { Id } from '@sernus/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';

import { RequestQuoteScreen } from '@/screens/request-quote';

/** Request a quote from a provider (`id`): a named quote service with `serviceId`, else a custom request. */
export default function RequestQuoteRoute() {
  const { id, serviceId } = useLocalSearchParams<{ id: string; serviceId?: string }>();
  const parsed = Id.safeParse(id);
  const service = serviceId ? Id.safeParse(serviceId) : null;
  return parsed.success ? <RequestQuoteScreen providerId={parsed.data} serviceId={service?.success ? service.data : undefined} /> : <Redirect href="/providers" />;
}
