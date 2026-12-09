import type { Env } from '../../../config/env.js';
import type { ServiceName } from '../logging/logger-options.js';

export interface MetricsOptions {
  resourceAttributes: Record<string, string>;
  exportIntervalMillis: number;
}

/**
 * OpenTelemetry metrics settings (architecture.md → Logging and monitoring). No OTLP endpoint, no
 * metrics: local runs and tests send nothing. One export a minute keeps Grafana's free tier at one
 * data point per series per minute.
 */
export const metricsOptions = (
  env: Partial<Pick<Env, 'NODE_ENV' | 'APP_ENV' | 'GIT_SHA' | 'OTEL_EXPORTER_OTLP_ENDPOINT'>>,
  service: ServiceName,
): MetricsOptions | undefined => {
  if (!env.OTEL_EXPORTER_OTLP_ENDPOINT) return undefined;
  return {
    resourceAttributes: {
      'service.namespace': 'sernus',
      'service.name': service,
      'service.version': env.GIT_SHA ?? 'dev',
      'deployment.environment.name': env.APP_ENV ?? env.NODE_ENV ?? 'development',
    },
    exportIntervalMillis: 60_000,
  };
};
