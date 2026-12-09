import { ThrottlerModule } from '@nestjs/throttler';

/**
 * Per-IP rate limits (default 120 requests a minute; routes tighten it with `@Throttle`).
 * Imported by the API and the worker: the worker loads every domain module, controllers and
 * their guards included, so it needs the throttler's options too.
 */
export const createThrottlerModule = () => ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]);
