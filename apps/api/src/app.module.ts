import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AppConfigModule } from './config/config.module.js';
import { HealthModule } from './health/health.module.js';
import { DOMAIN_MODULES } from './modules/index.js';
import { createLoggingModule } from './shared/infrastructure/logging/logging.module.js';
import { MetricsModule } from './shared/infrastructure/metrics/metrics.module.js';
import { RedisModule } from './shared/infrastructure/redis/redis.module.js';
import { PlatformModule } from './shared/platform.module.js';
import { OutboxModule } from './shared/infrastructure/outbox/outbox.module.js';
import { createThrottlerModule } from './shared/infrastructure/rate-limit/throttler.js';
import { PrismaModule } from './shared/infrastructure/prisma/prisma.module.js';
import { QueuesModule } from './shared/infrastructure/queues/queues.module.js';

/** HTTP + WebSocket application (entry point: main.ts). */
@Module({
  imports: [
    AppConfigModule,
    createLoggingModule('api'),
    RedisModule,
    MetricsModule,
    PlatformModule,
    EventEmitterModule.forRoot(),
    createThrottlerModule(),
    PrismaModule,
    QueuesModule,
    OutboxModule,
    HealthModule,
    ...DOMAIN_MODULES,
  ],
})
export class AppModule {}
