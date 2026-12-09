import * as Sentry from '@sentry/nestjs';
import type { ServiceName } from './shared/infrastructure/logging/logger-options.js';
import { sentryOptions } from './shared/infrastructure/errors/sentry-options.js';

/** Call first in main.ts and worker.ts. Reads process.env directly: config isn't loaded yet. */
export const initSentry = (service: ServiceName): void => {
  const env = { ...process.env, SENTRY_DSN: process.env.SENTRY_DSN || undefined } as Parameters<typeof sentryOptions>[0];
  const options = sentryOptions(env, service);
  if (options) Sentry.init(options);
};
