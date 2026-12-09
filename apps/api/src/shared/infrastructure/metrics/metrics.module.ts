import { Global, Module, type OnApplicationShutdown } from '@nestjs/common';
import { metrics, type Meter } from '@opentelemetry/api';
import { shutdownMetrics } from './meter-provider.js';

/** Injection token for the app's OpenTelemetry meter. */
export const METER = Symbol('METER');
export type { Meter };

/** API and worker: the `sernus` meter (no-op when metrics are off) and a flush on shutdown. */
@Global()
@Module({
  providers: [{ provide: METER, useFactory: (): Meter => metrics.getMeter('sernus') }],
  exports: [METER],
})
export class MetricsModule implements OnApplicationShutdown {
  async onApplicationShutdown(): Promise<void> {
    await shutdownMetrics();
  }
}
