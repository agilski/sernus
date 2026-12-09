import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppConfigModule } from './config/config.module.js';
import { HealthModule } from './health/health.module.js';
import { DOMAIN_MODULES } from './modules/index.js';
import { createLoggingModule } from './shared/infrastructure/logging/logging.module.js';
import { MetricsModule } from './shared/infrastructure/metrics/metrics.module.js';
import { RedisModule } from './shared/infrastructure/redis/redis.module.js';
import { PlatformModule } from './shared/platform.module.js';
import { OutboxModule } from './shared/infrastructure/outbox/outbox.module.js';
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
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    QueuesModule,
    OutboxModule,
    HealthModule,
    ...DOMAIN_MODULES,
  ],
})
export class AppModule {}
