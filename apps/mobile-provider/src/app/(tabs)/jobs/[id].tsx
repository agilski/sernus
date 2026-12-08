import { useLocalSearchParams } from 'expo-router';

import { JobDetailScreen } from '@/screens/job-detail';

export default function JobDetailRoute() {
  const { id } = useLocalSearchParams();
  return <JobDetailScreen id={id} />;
}
