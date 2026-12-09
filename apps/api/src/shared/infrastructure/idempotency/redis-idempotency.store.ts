import type {
  IdempotencyAcquireResult,
  IdempotencyStore,
  IdempotencyStoredPayload,
} from '@nestjs/idempotency';
import type { Redis } from 'ioredis';

/*
 * One Redis hash per key: `state` ('lock' | 'done'), `owner` (while locked), `fingerprint`,
 * `response` (JSON, once done). Expiry is the key's PEXPIRE, so an expired lock or record
 * doesn't exist for any call. Each method is one Lua script, so its check and its write
 * are atomic, as IdempotencyStore requires.
 */

const ACQUIRE = `
local state = redis.call('HGET', KEYS[1], 'state')
if state == 'lock' then
  return {'in-flight', redis.call('HGET', KEYS[1], 'fingerprint')}
elseif state == 'done' then
  local found = redis.call('HMGET', KEYS[1], 'fingerprint', 'response')
  return {'completed', found[1], found[2]}
end
redis.call('DEL', KEYS[1])
redis.call('HSET', KEYS[1], 'state', 'lock', 'owner', ARGV[1], 'fingerprint', ARGV[2])
redis.call('PEXPIRE', KEYS[1], ARGV[3])
return {'acquired'}`;

/** Prefix shared by complete, release and extend: only the owner of a live lock may act. */
const OWNS_LOCK = `
if redis.call('HGET', KEYS[1], 'state') ~= 'lock' or redis.call('HGET', KEYS[1], 'owner') ~= ARGV[1] then
  return 0
end`;

const COMPLETE = `${OWNS_LOCK}
redis.call('HSET', KEYS[1], 'state', 'done', 'response', ARGV[2])
redis.call('HDEL', KEYS[1], 'owner')
redis.call('PEXPIRE', KEYS[1], ARGV[3])
return 1`;

const RELEASE = `${OWNS_LOCK}
redis.call('DEL', KEYS[1])
return 1`;

const EXTEND = `${OWNS_LOCK}
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1`;

/** IdempotencyStore for @nestjs/idempotency, shared by every API instance through Redis. */
export class RedisIdempotencyStore implements IdempotencyStore {
  constructor(
    private readonly redis: Redis,
    private readonly prefix = 'idempotency:',
  ) {}

  async acquire(key: string, owner: string, fingerprint: string, lockTtl: number): Promise<IdempotencyAcquireResult> {
    const [state, storedFingerprint, response] = (await this.redis.eval(
      ACQUIRE,
      1,
      this.prefix + key,
      owner,
      fingerprint,
      lockTtl,
    )) as [string, string?, string?];
    if (state === 'in-flight') return { state, fingerprint: storedFingerprint ?? '' };
    if (state === 'completed') {
      return { state, fingerprint: storedFingerprint ?? '', response: JSON.parse(response ?? 'null') as IdempotencyStoredPayload };
    }
    return { state: 'acquired' };
  }

  async complete(key: string, owner: string, response: IdempotencyStoredPayload, ttl: number): Promise<boolean> {
    return (await this.redis.eval(COMPLETE, 1, this.prefix + key, owner, JSON.stringify(response), ttl)) === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    return (await this.redis.eval(RELEASE, 1, this.prefix + key, owner)) === 1;
  }

  async extend(key: string, owner: string, lockTtl: number): Promise<boolean> {
    return (await this.redis.eval(EXTEND, 1, this.prefix + key, owner, lockTtl)) === 1;
  }
}
