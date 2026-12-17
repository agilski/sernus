import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.js';
import { PRESENCE_TTL_MS, type Presence } from '../../application/presence.port.js';
import { createRedis } from '../redis/redis.js';

const key = (sessionId: string) => `presence:${sessionId}`;

/**
 * One sorted set per session: socket ids scored by when they stop counting. A socket dropped without
 * a disconnect (an instance died) lapses after PRESENCE_TTL_MS; the key itself expires too.
 */
@Injectable()
export class RedisPresence implements Presence, OnApplicationShutdown {
  readonly #redis;

  constructor(config: ConfigService<Env, true>) {
    this.#redis = createRedis(config.get('REDIS_URL', { infer: true }));
  }

  async online(sessionId: string, socketId: string): Promise<void> {
    await this.refresh([{ sessionId, socketId }]);
  }

  async offline(sessionId: string, socketId: string): Promise<void> {
    await this.#redis.zrem(key(sessionId), socketId);
  }

  async refresh(sockets: readonly { sessionId: string; socketId: string }[]): Promise<void> {
    if (sockets.length === 0) return;
    const until = Date.now() + PRESENCE_TTL_MS;
    const pipeline = this.#redis.pipeline();
    for (const s of sockets) {
      pipeline.zadd(key(s.sessionId), until, s.socketId);
      pipeline.pexpire(key(s.sessionId), PRESENCE_TTL_MS);
    }
    await pipeline.exec();
  }

  async connected(sessionIds: readonly string[]): Promise<Set<string>> {
    if (sessionIds.length === 0) return new Set();
    const now = Date.now();
    const pipeline = this.#redis.pipeline();
    for (const id of sessionIds) pipeline.zcount(key(id), now, '+inf');
    const counts = (await pipeline.exec()) ?? [];
    return new Set(sessionIds.filter((_, i) => Number(counts[i]?.[1] ?? 0) > 0));
  }

  async onApplicationShutdown(): Promise<void> {
    await this.#redis.quit().catch(() => undefined);
  }
}
