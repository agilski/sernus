import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Emitter } from '@socket.io/redis-emitter';
import type { Env } from '../../../config/env.js';
import type { Realtime } from '../../application/realtime.port.js';
import { createRedis } from '../redis/redis.js';

/** The Socket.IO Redis emitter: the API instances' Redis adapter hands each message to their sockets. */
@Injectable()
export class RedisRealtime implements Realtime, OnApplicationShutdown {
  readonly #redis;
  readonly #emitter;

  constructor(config: ConfigService<Env, true>) {
    this.#redis = createRedis(config.get('REDIS_URL', { infer: true }));
    this.#emitter = new Emitter(this.#redis);
  }

  emit(rooms: readonly string[], event: string, payload: unknown): void {
    if (rooms.length > 0) this.#emitter.to([...rooms]).emit(event, payload);
  }

  disconnect(room: string, except?: string): void {
    const target = this.#emitter.in(room);
    (except ? target.except(except) : target).disconnectSockets(true);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.#redis.quit().catch(() => undefined);
  }
}
