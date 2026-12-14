import { Inject, Injectable } from '@nestjs/common';
import type { Counter, Meter } from '@opentelemetry/api';
import type { CustomerNotThereRequest } from '@sernus/contracts';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { METER } from '../../../shared/infrastructure/metrics/metrics.module.js';
import { BookingJobs } from '../../booking/application/booking-jobs.js';
import { BookingLive } from '../../booking/application/booking-live.js';
import { CustomerNotThereUseCase } from '../../booking/application/no-show.use-case.js';
import { StartTripUseCase } from '../../booking/application/start-trip.use-case.js';
import { TeamRoster } from '../../providers/application/team-roster.js';
import type { TrackingBookings, TrackingSession, TrackingSignals } from '../application/ports/tracking.ports.js';

/** The booking through booking's exported StartTripUseCase, CustomerNotThereUseCase, BookingJobs and BookingLive; membership through providers' TeamRoster. */
@Injectable()
export class TrackingBookingsAdapter implements TrackingBookings {
  constructor(
    private readonly startTripUseCase: StartTripUseCase,
    private readonly notThere: CustomerNotThereUseCase,
    private readonly jobs: BookingJobs,
    private readonly live: BookingLive,
    private readonly roster: TeamRoster,
  ) {}

  memberIdOf(orgId: string, userId: string) {
    return this.roster.memberIdOf(orgId, userId);
  }

  startTrip(member: MemberContext, bookingId: string, version: number, open: Parameters<TrackingBookings['startTrip']>[3]) {
    return this.startTripUseCase.execute(member, bookingId, { version }, open);
  }

  customerNotThere(member: MemberContext, bookingId: string, body: CustomerNotThereRequest, arrivedAt: Date | null) {
    return this.notThere.execute(member, bookingId, body, arrivedAt);
  }

  async statusOf(bookingId: string) {
    return (await this.jobs.statuses([bookingId])).get(bookingId) ?? null;
  }

  canWatch(viewer: { user: AuthUser; member: MemberContext | null }, bookingId: string) {
    return this.live.canWatch(viewer, bookingId);
  }
}

/**
 * A gap in a trip's points: `tracking.gap` in the log (ids and seconds only, never a location) and
 * `sernus.tracking.gaps`; a trip running late (8.3): `tracking.running_late` and
 * `sernus.tracking.running_late` (no labels: ids never become metric labels).
 */
@Injectable()
export class LoggedTrackingSignals implements TrackingSignals {
  readonly #gaps: Counter;
  readonly #late: Counter;

  constructor(
    @InjectPinoLogger(LoggedTrackingSignals.name) private readonly logger: PinoLogger,
    @Inject(METER) meter: Meter,
  ) {
    this.#gaps = meter.createCounter('sernus.tracking.gaps', { description: 'Stretches of more than 2 minutes without a location point during On the way' });
    this.#late = meter.createCounter('sernus.tracking.running_late', { description: 'Trips still On the way 30 minutes past their ETA or start' });
  }

  late(session: Pick<TrackingSession, 'id' | 'bookingId'>): void {
    this.#late.add(1);
    this.logger.info({ event: 'tracking.running_late', sessionId: session.id, bookingId: session.bookingId }, 'Trip running late');
  }

  gap(session: Pick<TrackingSession, 'id' | 'bookingId'>, seconds: number): void {
    this.#gaps.add(1);
    this.logger.warn({ event: 'tracking.gap', sessionId: session.id, bookingId: session.bookingId, gapSeconds: seconds }, 'No location point for over 2 minutes');
  }
}

/** `sernus.tracking.silent_trips`: trips On the way with no point for 2 minutes (the "Tracking gap" alert). Worker only. */
export const registerTrackingMetrics = (meter: Meter, silentTrips: () => Promise<number>): void => {
  meter
    .createObservableGauge('sernus.tracking.silent_trips', { description: 'Trips On the way with no location point for 2 minutes' })
    .addCallback(async (result) => {
      result.observe(await silentTrips());
    });
};
