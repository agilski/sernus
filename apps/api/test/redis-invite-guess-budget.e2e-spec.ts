import { Redis } from 'ioredis';
import { RedisInviteGuessBudget } from '../src/modules/providers/infrastructure/redis-invite-guess-budget.js';
import { FakeClock } from './fakes/identity.fakes.js';

// Requires Redis: `pnpm infra:up` from the repo root.
describe('RedisInviteGuessBudget', () => {
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  // A prefix per test keeps runs apart from each other and from real data in the dev Redis.
  let n = 0;
  const prefix = () => `test:invite-guesses:${Date.now()}:${n++}:`;
  const budget = (clock: FakeClock, p = prefix()) => ({ prefix: p, budget: new RedisInviteGuessBudget(redis, clock, { limit: 3, windowSeconds: 3600, prefix: p }) });

  afterAll(async () => {
    const keys = await redis.keys('test:invite-guesses:*');
    if (keys.length) await redis.del(...keys);
    await redis.quit();
  });

  it('allows tries up to the limit, shared by every caller; a right code gives its try back', async () => {
    const clock = new FakeClock(new Date('2026-12-11T03:10:00.000Z'));
    const a = budget(clock);
    const b = new RedisInviteGuessBudget(redis, clock, { limit: 3, windowSeconds: 3600, prefix: a.prefix });
    expect(await a.budget.take()).toBeTruthy();
    expect(await b.take()).toBeTruthy();
    const third = await a.budget.take();
    await a.budget.giveBack(third!);
    expect(await b.take()).toBeTruthy();
    expect(await a.budget.take()).toBeNull();
    expect(await b.take()).toBeNull();
  });

  it('tries sent at the same moment can’t go past the limit', async () => {
    const { budget: guesses } = budget(new FakeClock(new Date('2026-12-11T05:10:00.000Z')));
    const results = await Promise.all(Array.from({ length: 50 }, () => guesses.take()));
    expect(results.filter((t) => t !== null)).toHaveLength(3);
  });

  it('starts again in the next window, and the count expires on its own', async () => {
    const clock = new FakeClock(new Date('2026-12-11T03:59:00.000Z'));
    const { budget: guesses, prefix: p } = budget(clock);
    for (let i = 0; i < 3; i++) await guesses.take();
    expect(await guesses.take()).toBeNull();
    const [key] = await redis.keys(`${p}*`);
    expect(await redis.ttl(key!)).toBeGreaterThan(3600);
    expect(await redis.ttl(key!)).toBeLessThanOrEqual(7200);
    clock.advanceMinutes(1);
    expect(await guesses.take()).toBeTruthy();
  });

  it('a try given back after the hour changes goes back to the hour it came from', async () => {
    const clock = new FakeClock(new Date('2026-12-11T06:59:59.900Z'));
    const { budget: guesses } = budget(clock);
    const ticket = await guesses.take();
    clock.advanceMinutes(1);
    for (let i = 0; i < 3; i++) expect(await guesses.take()).toBeTruthy();
    await guesses.giveBack(ticket!);
    expect(await guesses.take()).toBeNull();
  });
});
