import { Inject, Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { BookingStatus } from '@sernus/contracts';
import type { Env } from '../../config/env.js';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { TripFactsRegistry } from '../../shared/infrastructure/access/trip-facts-registry.js';
import { HousekeepingTasks } from '../../shared/infrastructure/housekeeping/housekeeping-tasks.js';
import { METER, type Meter } from '../../shared/infrastructure/metrics/metrics.module.js';
import { OutboxHandlers } from '../../shared/infrastructure/outbox/outbox-handlers.js';
import { BookingModule } from '../booking/booking.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { LATEST_POSITIONS, TRACKING_BOOKINGS, TRACKING_REPOSITORY, TRACKING_SIGNALS, TRACKING_TOKENS } from './application/ports/tracking.ports.js';
import { Trips } from './application/trips.js';
import { LoggedTrackingSignals, registerTrackingMetrics, TrackingBookingsAdapter } from './infrastructure/adapters.js';
import { JwtTrackingTokens } from './infrastructure/jwt-tracking-tokens.js';
import { PrismaTrackingRepository } from './infrastructure/prisma-tracking.repository.js';
import { RedisLatestPositions } from './infrastructure/redis-latest-positions.js';
import { TrackingController, TrackingTokenGuard } from './presentation/tracking.controller.js';

const DAY = 86_400_000;

/**
 * Tracking bounded context (roadmap 8.1, 8.3).
 * Owns: trips during On the way: `POST /provider/jobs/:id/start-trip` moves the booking (booking's
 * StartTripUseCase, from 2 hours before the start) and opens the trip with its first point in one
 * transaction, then answers with a 2-hour token that can only post this trip's points
 * (`POST /tracking/:bookingId/points`, batches stored once per clientPointId). The newest point
 * is kept in Redis and sent to `booking:{id}` (`tracking.location_updated`) with a straight-line
 * ETA; the screens read `GET /bookings/:id/tracking` and `/provider/bookings/:id/tracking`.
 * Reacts to: BookingStatusChanged ('tracking.end-trip': leaving On the way closes the trip with
 * its distance and sends `tracking.stopped`; points are refused from then on).
 * 8.3: a trip keeps when the operator arrived (the first point within 100 m of the pin) and when it
 * runs late (30 minutes past the later of the first ETA and the start). `POST
 * /provider/jobs/:id/customer-not-there` hands the arrival to booking's CustomerNotThereUseCase.
 * Publishes: TripRunningLate (outbox; the provider's Needs action item in 10.x).
 * Housekeeping: 'tracking.retention' deletes raw points after 30 days (summaries stay);
 * 'tracking.running-late' (every minute) flags trips once and sends `tracking.running_late`.
 * Signals: `tracking.gap` log and `sernus.tracking.gaps`; `tracking.running_late` log and
 * `sernus.tracking.running_late`; `sernus.tracking.silent_trips` (worker).
 * Postgres schema: tracking.* (sessions, points; no other module reads them).
 * Every batch and token renewal re-checks that the holder is still the trip's operator and an active
 * member of the team (TeamRoster), so a token stops working when its holder leaves the team.
 * Uses: StartTripUseCase, BookingJobs and BookingLive (booking), TeamRoster (providers).
 */
@Module({
  imports: [BookingModule, ProvidersModule],
  controllers: [TrackingController],
  providers: [
    Trips,
    TrackingTokenGuard,
    { provide: CLOCK, useValue: systemClock },
    { provide: TRACKING_REPOSITORY, useClass: PrismaTrackingRepository },
    { provide: LATEST_POSITIONS, useClass: RedisLatestPositions },
    { provide: TRACKING_BOOKINGS, useClass: TrackingBookingsAdapter },
    { provide: TRACKING_SIGNALS, useClass: LoggedTrackingSignals },
    {
      provide: TRACKING_TOKENS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => new JwtTrackingTokens(config.get('JWT_ACCESS_SECRET', { infer: true })),
    },
  ],
  exports: [Trips],
})
export class TrackingModule implements OnModuleInit {
  constructor(
    private readonly trips: Trips,
    private readonly handlers: OutboxHandlers,
    private readonly tasks: HousekeepingTasks,
    private readonly facts: TripFactsRegistry,
  ) {}

  onModuleInit(): void {
    this.facts.use({ arrivalsOf: (orgId) => this.trips.arrivalsOf(orgId) });
    this.handlers.on<{ bookingId: string; from: BookingStatus | null; to: BookingStatus }>('BookingStatusChanged', 'tracking.end-trip', ({ payload, occurredAt }) =>
      this.trips.end(payload, new Date(occurredAt)),
    );
    this.tasks.every('tracking.retention', DAY, () => this.trips.deleteOldPoints());
    this.tasks.every('tracking.running-late', 60_000, () => this.trips.flagLate());
  }
}

@Injectable()
class TrackingMetrics implements OnModuleInit {
  constructor(
    @Inject(METER) private readonly meter: Meter,
    private readonly trips: Trips,
  ) {}

  onModuleInit(): void {
    registerTrackingMetrics(this.meter, () => this.trips.silentTrips());
  }
}

/** Worker only: reports trips gone silent (one reporter, so the count isn't repeated per API instance). */
@Module({
  imports: [TrackingModule],
  providers: [TrackingMetrics],
})
export class TrackingWorkerModule {}
