import { idempotencyStoreContract } from '@nestjs/idempotency/testing';
import { Redis } from 'ioredis';
import { RedisIdempotencyStore } from '../src/shared/infrastructure/idempotency/redis-idempotency.store.js';

// Requires Redis: `pnpm infra:up` from the repo root.
describe('RedisIdempotencyStore', () => {
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  // A prefix per run keeps the cases apart from other data in the dev Redis.
  const prefix = `test:idem:${Date.now()}:`;

  afterAll(async () => {
    const keys = await redis.keys(`${prefix}*`);
    if (keys.length) await redis.del(...keys);
    await redis.quit();
  });

  // Redis's clock can't be faked, so expiry cases wait in real time (about 3.25 × lockTtl). The
  // contract allows lockTtl / 4 of slack; at 200 ms (50 ms) a busy machine flaked, so the package default, 600 ms (150 ms).
  for (const { name, run } of idempotencyStoreContract(() => new RedisIdempotencyStore(redis, prefix), { lockTtl: 600 })) {
    it(name, run, 10_000);
  }
});
