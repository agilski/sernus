import { Global, Module } from '@nestjs/common';
import { PRESENCE } from '../../application/presence.port.js';
import { REALTIME } from '../../application/realtime.port.js';
import { RedisPresence } from './redis-presence.js';
import { RedisRealtime } from './redis-realtime.js';

/** Live updates to sockets and who is connected (presence), for every module, in the API and the worker. */
@Global()
@Module({
  providers: [RedisRealtime, { provide: REALTIME, useExisting: RedisRealtime }, RedisPresence, { provide: PRESENCE, useExisting: RedisPresence }],
  exports: [REALTIME, PRESENCE],
})
export class RealtimeModule {}
