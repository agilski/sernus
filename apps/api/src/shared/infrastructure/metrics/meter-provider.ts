import { metrics } from '@opentelemetry/api';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-proto';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { MeterProvider, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import type { MetricsOptions } from './metrics-options.js';

let provider: MeterProvider | undefined;

/**
 * Registers the global meter provider, exporting over OTLP to Grafana Cloud. The exporter reads
 * OTEL_EXPORTER_OTLP_ENDPOINT, _HEADERS and _PROTOCOL itself. Until this runs (and in tests),
 * `metrics.getMeter()` returns a no-op meter.
 */
export const startMetrics = (options: MetricsOptions): void => {
  provider = new MeterProvider({
    resource: resourceFromAttributes(options.resourceAttributes),
    readers: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter(),
        exportIntervalMillis: options.exportIntervalMillis,
      }),
    ],
  });
  metrics.setGlobalMeterProvider(provider);
};

/** Sends the last data points on shutdown (Railway redeploys send SIGTERM). */
export const shutdownMetrics = async (): Promise<void> => {
  await provider?.shutdown();
  provider = undefined;
};
