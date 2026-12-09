import * as Sentry from '@sentry/nestjs';
import { normalizeEnv } from './config/env.js';
import type { ServiceName } from './shared/infrastructure/logging/logger-options.js';
import { sentryOptions } from './shared/infrastructure/errors/sentry-options.js';
import { startMetrics } from './shared/infrastructure/metrics/meter-provider.js';
import { metricsOptions } from './shared/infrastructure/metrics/metrics-options.js';

/**
 * Call first in main.ts and worker.ts: Sentry for errors, OpenTelemetry metrics for Grafana.
 * Reads process.env directly (config isn't loaded yet), normalized like the config.
 */
export const initObservability = (service: ServiceName): void => {
  const env = normalizeEnv(process.env) as Parameters<typeof sentryOptions>[0] & Parameters<typeof metricsOptions>[0];

  const sentry = sentryOptions(env, service);
  if (sentry) Sentry.init(sentry);

  const metrics = metricsOptions(env, service);
  if (metrics) startMetrics(metrics);
};
