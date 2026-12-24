import * as Sentry from '@sentry/react-native';
import { sentryOptions } from '@sernus/mobile-core';

/**
 * Sentry for errors and crashes, started once by the root layout before anything renders. Without
 * EXPO_PUBLIC_SENTRY_DSN (development, tests) it sends nothing. Privacy settings: mobile-core's sentryOptions.
 */
export function startSentry(): void {
  const options = sentryOptions({
    dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
    environment: process.env.EXPO_PUBLIC_APP_ENV ?? (__DEV__ ? 'development' : 'production'),
    app: 'mobile-customer',
  });
  if (options) Sentry.init(options);
}
