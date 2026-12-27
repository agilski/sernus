import { useLocalSearchParams } from 'expo-router';

import { AddAddressScreen } from '@/screens/add-address';

export default function Route() {
  // `pick=1`: opened from the booking form, which uses the new address.
  const { pick } = useLocalSearchParams<{ pick?: string }>();
  return <AddAddressScreen pickAfterSave={pick === '1'} />;
}
