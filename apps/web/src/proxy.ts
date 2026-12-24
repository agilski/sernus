import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

/** Sends customer URLs without a locale (`/`, `/providers`) to the visitor's language (English at launch). */
export default createMiddleware(routing);

export const config = {
  // Not the provider and admin apps, the API proxy, Next internals or files.
  matcher: ['/((?!(?:provider|admin|api)(?:/|$)|_next|_vercel|.*\\..*).*)'],
};
