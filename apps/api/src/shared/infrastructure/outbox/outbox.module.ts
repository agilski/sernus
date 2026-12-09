import { Global, Inject, Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { METER, type Meter } from '../metrics/metrics.module.js';
import { OutboxHandlers } from './outbox-handlers.js';
import { registerOutboxMetrics } from './outbox.metrics.js';
import { OutboxProcessor } from './outbox.processor.js';
import { OutboxRelay } from './outbox.relay.js';
import { OutboxWriter } from './outbox.writer.js';

/** API and worker: write events (OutboxWriter) and register reactions (OutboxHandlers). */
@Global()
@Module({
  providers: [OutboxWriter, OutboxHandlers],
  exports: [OutboxWriter, OutboxHandlers],
})
export class OutboxModule {}

@Injectable()
class OutboxMetrics implements OnModuleInit {
  constructor(
    @Inject(METER) private readonly meter: Meter,
    private readonly relay: OutboxRelay,
  ) {}

  onModuleInit(): void {
    registerOutboxMetrics(this.meter, this.relay);
  }
}

/** Worker only: publishes committed events, runs their handlers and reports outbox lag. */
@Module({
  providers: [OutboxRelay, OutboxProcessor, OutboxMetrics],
})
export class OutboxRelayModule {}
