import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { AppConfigModule } from './config/config.module.js';
import { BillingWorkerModule } from './modules/billing/billing-worker.module.js';
import { SupportWorkerModule } from './modules/support/support-worker.module.js';
import { BookingWorkerModule } from './modules/booking/booking-worker.module.js';
import { TrackingWorkerModule } from './modules/tracking/tracking.module.js';
import { DOMAIN_MODULES } from './modules/index.js';
import { createLoggingModule } from './shared/infrastructure/logging/logging.module.js';
import { MetricsModule } from './shared/infrastructure/metrics/metrics.module.js';
import { RedisModule } from './shared/infrastructure/redis/redis.module.js';
import { HousekeepingModule, HousekeepingWorkerModule } from './shared/infrastructure/housekeeping/housekeeping.module.js';
import { AccessModule } from './shared/infrastructure/access/access.module.js';
import { RealtimeModule } from './shared/infrastructure/realtime/realtime.module.js';
import { AdminAuditModule } from './shared/infrastructure/admin-audit/admin-audit.module.js';
import { OutboxModule, OutboxRelayModule } from './shared/infrastructure/outbox/outbox.module.js';
import { createThrottlerModule } from './shared/infrastructure/rate-limit/throttler.js';
import { PrismaModule } from './shared/infrastructure/prisma/prisma.module.js';
import { QueuesModule } from './shared/infrastructure/queues/queues.module.js';

/**
 * Background worker (entry point: worker.ts). Same codebase and image as the api,
 * different start command. Hosts BullMQ processors (auto-cancel, reminders,
 * notifications, outbox publishing) and cron sweeps. Never exposed publicly.
 */
@Module({
  imports: [
    AppConfigModule,
    createLoggingModule('worker'),
    RedisModule,
    MetricsModule,
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    createThrottlerModule(),
    PrismaModule,
    QueuesModule,
    OutboxModule,
    AdminAuditModule,
    AccessModule,
    RealtimeModule,
    OutboxRelayModule,
    HousekeepingModule,
    HousekeepingWorkerModule,
    ...DOMAIN_MODULES,
    BookingWorkerModule,
    BillingWorkerModule,
    SupportWorkerModule,
    TrackingWorkerModule,
  ],
})
export class WorkerModule {}
