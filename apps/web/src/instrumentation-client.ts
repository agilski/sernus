import * as Sentry from '@sentry/nextjs';
import { sentryOptions } from './lib/sentry-options';

// Runs in the browser before the app starts: Sentry for errors only (no navigation tracing, so no
// onRouterTransitionStart export).
const options = sentryOptions({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_APP_ENV ?? process.env.NODE_ENV,
  runtime: 'browser',
});
if (options) Sentry.init(options);
