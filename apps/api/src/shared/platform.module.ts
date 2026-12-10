import { Inject, Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { IdempotencyModule, IdempotencyStorage } from '@nestjs/idempotency';
import * as Sentry from '@sentry/nestjs';
import type { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';
import type { AuthUser } from './application/auth-user.js';
import { httpMetricsMiddleware } from './infrastructure/metrics/http-metrics.js';
import { METER, type Meter } from './infrastructure/metrics/metrics.module.js';
import { RedisIdempotencyStore } from './infrastructure/idempotency/redis-idempotency.store.js';
import { REDIS } from './infrastructure/redis/redis.module.js';
import { requestContextMiddleware } from './infrastructure/request-context/request-context.js';
import { ApiExceptionFilter } from './presentation/api-exception.filter.js';
import { createValidationPipe } from './presentation/validation.js';

/**
 * HTTP plumbing for the API (not the worker): request context and x-request-id, request metrics, Zod
 * validation, the ApiError body for every error, and Idempotency-Key handling for writes
 * marked `@Idempotent()`. Registered here rather than in main.ts so e2e tests get it too.
 */
@Module({
  imports: [
    IdempotencyModule.forRoot({
      // Runs after guards: each signed-in user gets their own key namespace.
      scope: (req: { user?: AuthUser }) => req.user?.userId,
    }),
  ],
  providers: [
    { provide: APP_PIPE, useFactory: createValidationPipe },
    {
      provide: APP_FILTER,
      inject: [PinoLogger],
      useFactory: (logger: PinoLogger) => {
        logger.setContext(ApiExceptionFilter.name);
        return new ApiExceptionFilter(logger, (error) => Sentry.captureException(error));
      },
    },
    {
      provide: RedisIdempotencyStore,
      inject: [REDIS, IdempotencyStorage],
      useFactory: (redis: Redis, storage: IdempotencyStorage) => {
        const store = new RedisIdempotencyStore(redis);
        storage.registerSource(store);
        return store;
      },
    },
  ],
})
export class PlatformModule implements NestModule {
  constructor(@Inject(METER) private readonly meter: Meter) {}

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(requestContextMiddleware, httpMetricsMiddleware(this.meter)).forRoutes('*');
  }
}
