import * as Sentry from '@sentry/nextjs';
import { sentryOptions } from './lib/sentry-options';

/** Runs once when a Next.js server starts (Node.js, or the edge runtime): Sentry for server errors. */
export function register() {
  const options = sentryOptions({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    environment: process.env.NEXT_PUBLIC_APP_ENV ?? process.env.NODE_ENV,
    runtime: process.env.NEXT_RUNTIME === 'edge' ? 'edge' : 'nodejs',
  });
  if (options) Sentry.init(options);
}

/** Errors thrown while rendering server components, route handlers and server actions. */
export const onRequestError = Sentry.captureRequestError;
