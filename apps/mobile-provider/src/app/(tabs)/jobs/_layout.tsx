import { usePageTransitions } from '@sernus/mobile-ui';
import { Stack } from 'expo-router';

export default function JobsLayout() {
  const { stack } = usePageTransitions();
  return <Stack screenOptions={{ headerShown: false, ...stack }} />;
}
