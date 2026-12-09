import type { NodeOptions } from '@sentry/nestjs';
import type { Env } from '../../../config/env.js';
import type { ServiceName } from '../logging/logger-options.js';

/**
 * Sentry for errors only (tracing comes with OpenTelemetry at the end of development, then
 * `enableOpenTelemetrySetup: false`). No DSN, no Sentry: local runs and tests send nothing.
 */
export const sentryOptions = (
  env: Partial<Pick<Env, 'NODE_ENV' | 'APP_ENV' | 'SENTRY_DSN' | 'GIT_SHA'>>,
  service: ServiceName,
): NodeOptions | undefined => {
  if (!env.SENTRY_DSN) return undefined;
  return {
    dsn: env.SENTRY_DSN,
    environment: env.APP_ENV ?? env.NODE_ENV ?? 'development',
    ...(env.GIT_SHA ? { release: env.GIT_SHA } : {}),
    // Sentry 11 collects request data by default; logs and errors carry ids, never personal data.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      databaseQueryData: false,
      queues: false,
    },
    initialScope: { tags: { service } },
  };
};
