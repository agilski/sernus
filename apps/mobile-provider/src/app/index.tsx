import { useAuth } from '@sernus/mobile-core';
import { Redirect } from 'expo-router';

/** My jobs when signed in, sign-in otherwise. */
export default function Index() {
  const { status } = useAuth();
  return <Redirect href={status === 'signedIn' ? '/jobs' : '/sign-in'} />;
}
