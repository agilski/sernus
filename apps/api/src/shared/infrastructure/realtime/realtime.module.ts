import { Global, Module } from '@nestjs/common';
import { REALTIME } from '../../application/realtime.port.js';
import { RedisRealtime } from './redis-realtime.js';

/** Live updates to sockets, for every module, in the API and the worker. */
@Global()
@Module({
  providers: [RedisRealtime, { provide: REALTIME, useExisting: RedisRealtime }],
  exports: [REALTIME],
})
export class RealtimeModule {}
