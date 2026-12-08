import { Redirect } from 'expo-router';

/** Until auth is wired up, open the sign-in screen. */
export default function Index() {
  return <Redirect href="/sign-in" />;
}
