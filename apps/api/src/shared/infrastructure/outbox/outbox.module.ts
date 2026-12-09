import { Global, Module } from '@nestjs/common';
import { OutboxHandlers } from './outbox-handlers.js';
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

/** Worker only: publishes committed events and runs their handlers. */
@Module({
  providers: [OutboxRelay, OutboxProcessor],
})
export class OutboxRelayModule {}
