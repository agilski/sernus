import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../../../shared/infrastructure/redis/redis.module.js';
import type { LatestPositions, StoredPoint } from '../application/ports/tracking.ports.js';

/** Long enough for any trip; a trip's key is cleared when it ends. */
const KEEP_MS = 24 * 3_600_000;
const key = (bookingId: string) => `tracking:latest:${bookingId}`;

/** Sets the point only when newer than the kept one, in one step (two API instances may race). */
const OFFER = `
local kept = redis.call('HGET', KEYS[1], 't')
if kept and tonumber(kept) >= tonumber(ARGV[1]) then return 0 end
redis.call('HSET', KEYS[1], 't', ARGV[1], 'p', ARGV[2])
redis.call('PEXPIRE', KEYS[1], ARGV[3])
return 1`;

type Kept = Omit<StoredPoint, 'recordedAt'> & { recordedAt: string };

/** Each trip's newest position in Redis (`tracking:latest:{bookingId}`). */
@Injectable()
export class RedisLatestPositions implements LatestPositions {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async offer(bookingId: string, point: StoredPoint): Promise<boolean> {
    const kept: Kept = { ...point, recordedAt: point.recordedAt.toISOString() };
    return (await this.redis.eval(OFFER, 1, key(bookingId), String(point.recordedAt.getTime()), JSON.stringify(kept), String(KEEP_MS))) === 1;
  }

  async get(bookingId: string): Promise<StoredPoint | null> {
    const raw = await this.redis.hget(key(bookingId), 'p');
    if (!raw) return null;
    const kept = JSON.parse(raw) as Kept;
    return { ...kept, recordedAt: new Date(kept.recordedAt) };
  }

  async clear(bookingId: string): Promise<void> {
    await this.redis.del(key(bookingId));
  }
}
