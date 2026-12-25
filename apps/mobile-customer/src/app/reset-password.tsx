import { useLinkingURL } from 'expo-linking';

import { ResetPasswordScreen } from '@/screens/reset-password';
import { resetTokenFrom } from '@/utils/reset-link';

/** The emailed link (`…/reset-password#token=…`) lands here; the token is read from the URL, never from route params. */
export default function Route() {
  return <ResetPasswordScreen token={resetTokenFrom(useLinkingURL())} />;
}
