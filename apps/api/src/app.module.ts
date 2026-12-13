import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AppConfigModule } from './config/config.module.js';
import { HealthModule } from './health/health.module.js';
import { DOMAIN_MODULES } from './modules/index.js';
import { createLoggingModule } from './shared/infrastructure/logging/logging.module.js';
import { MetricsModule } from './shared/infrastructure/metrics/metrics.module.js';
import { RedisModule } from './shared/infrastructure/redis/redis.module.js';
import { PlatformModule } from './shared/platform.module.js';
import { HousekeepingModule } from './shared/infrastructure/housekeeping/housekeeping.module.js';
import { AccessModule } from './shared/infrastructure/access/access.module.js';
import { RealtimeModule } from './shared/infrastructure/realtime/realtime.module.js';
import { AdminAuditModule } from './shared/infrastructure/admin-audit/admin-audit.module.js';
import { OutboxModule } from './shared/infrastructure/outbox/outbox.module.js';
import { RateLimitModule } from './shared/infrastructure/rate-limit/rate-limit.module.js';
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
    AdminAuditModule,
    AccessModule,
    RealtimeModule,
    HousekeepingModule,
    HealthModule,
    ...DOMAIN_MODULES,
    // After the domain modules: its global guard must run after the auth guard (see the module).
    RateLimitModule,
  ],
})
export class AppModule {}
