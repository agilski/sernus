import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import type { Env } from '../../../config/env.js';
import { clientIp } from './client-ip.js';

/**
 * Per-IP rate limits (default 120 requests a minute; routes tighten it with `@Throttle`), keyed
 * by `clientIp` (`CLIENT_IP_HEADER` behind Railway). Imported by the API and the worker: the
 * worker loads every domain module, controllers and their guards included, so it needs the
 * throttler's options too.
 */
export const createThrottlerModule = () =>
  ThrottlerModule.forRootAsync({
    inject: [ConfigService],
    useFactory: (config: ConfigService<Env, true>) => {
      const header = config.get('CLIENT_IP_HEADER', { infer: true });
      return {
        throttlers: [{ ttl: 60_000, limit: 120 }],
        getTracker: (req) => clientIp(req as Parameters<typeof clientIp>[0], header),
      };
    },
  });
