import { Redirect } from 'expo-router';

/** Browsing is open (product.md → Customer accounts): everyone starts on Home. */
export default function Index() {
  return <Redirect href="/home" />;
}
