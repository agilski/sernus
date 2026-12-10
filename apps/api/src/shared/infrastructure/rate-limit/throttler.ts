import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import type { Env } from '../../../config/env.js';
import { rateLimitKey } from './client-ip.js';

/**
 * Rate limits on every route (the global guard is in `RateLimitModule`): 120 requests a minute
 * per route by default, tightened per route with `@Throttle`. Counted per user when logged in,
 * otherwise per client IP (`CLIENT_IP_HEADER` behind Railway); see `rateLimitKey`. Imported by the
 * API and the worker: the worker loads every domain module, so it needs the throttler's options.
 *
 * Counts live in this process's memory. Before running more than one API instance, give this
 * module a Redis `storage` (shared counts); otherwise each instance counts alone and every limit
 * is multiplied by the number of instances.
 */
export const createThrottlerModule = () =>
  ThrottlerModule.forRootAsync({
    inject: [ConfigService],
    useFactory: (config: ConfigService<Env, true>) => {
      const header = config.get('CLIENT_IP_HEADER', { infer: true });
      return {
        throttlers: [{ ttl: 60_000, limit: 120 }],
        getTracker: (req) => rateLimitKey(req as Parameters<typeof rateLimitKey>[0], header),
      };
    },
  });
