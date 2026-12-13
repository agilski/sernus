import { Inject, Injectable } from '@nestjs/common';
import { pendingDeadline, pendingReminderTimes, type BookingStatus } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError } from '../../../shared/domain/errors.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';
import { BOOKING_SLOTS, type BookingSlots } from './ports/booking-sources.port.js';
import { BOOKING_TIMER_QUEUE, type BookingTimerQueue } from './ports/booking-timers.port.js';

/** A booking changed under the sweep: skip it (the next run sees it). Anything else fails the run. */
const lostRace = (error: unknown): false => {
  if (error instanceof ConflictError) return false;
  throw error;
};

/** Most bookings one sweep run cancels; the next run takes the rest. */
const SWEEP_LIMIT = 100;

/**
 * On BookingCreated: the auto-cancel job at 1 hour before the start and a reminder every 2 hours
 * before it. Each job re-checks the booking when it runs, so jobs left behind by a confirm or a
 * cancel do nothing.
 */
@Injectable()
export class ScheduleBookingTimersUseCase {
  constructor(@Inject(BOOKING_TIMER_QUEUE) private readonly queue: BookingTimerQueue) {}

  async execute(input: { bookingId: string; startsAt: Date; submittedAt: Date }): Promise<void> {
    const forStart = input.startsAt.toISOString();
    for (const at of pendingReminderTimes(input.submittedAt, input.startsAt)) await this.queue.add('reminder', input.bookingId, at, forStart);
    await this.queue.add('auto-cancel', input.bookingId, pendingDeadline(input.startsAt));
  }
}

/**
 * On BookingStatusChanged: a booking that left Pending (confirmed, declined, cancelled) drops its
 * auto-cancel job. Reminders are left to run and find it no longer Pending (they do nothing).
 */
@Injectable()
export class ClearBookingTimersUseCase {
  constructor(@Inject(BOOKING_TIMER_QUEUE) private readonly queue: BookingTimerQueue) {}

  async execute(change: { bookingId: string; from: BookingStatus | null; to: BookingStatus }): Promise<void> {
    if (change.from === 'pending' && change.to !== 'pending') await this.queue.remove('auto-cancel', change.bookingId);
  }
}

/** The auto-cancel job: a still-Pending booking past its time is cancelled and its slot released together. */
@Injectable()
export class AutoCancelBookingUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(BOOKING_SLOTS) private readonly slots: BookingSlots,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** False when there was nothing to do (gone, answered, or not due yet). A lost race throws (409). */
  execute(bookingId: string): Promise<boolean> {
    return this.uow.run(async () => {
      const booking = await this.bookings.get(bookingId);
      if (!booking?.autoCancel({ now: this.clock.now() })) return false;
      await this.store.save(booking);
      await this.slots.release(bookingId, 'auto_cancelled');
      return true;
    });
  }
}

/** A reminder job: tells the provider a booking still waits for an answer (notifications sends it). */
@Injectable()
export class RemindPendingBookingUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** `forStart`: the start it was added for; once the time changed (6.6) it does nothing (new reminders replace it). */
  async execute(bookingId: string, forStart?: string): Promise<boolean> {
    const booking = await this.bookings.get(bookingId);
    if (!booking || (forStart !== undefined && booking.snapshot().startsAt.toISOString() !== forStart)) return false;
    if (!booking.remindPending({ now: this.clock.now() })) return false;
    await this.store.announce(booking);
    return true;
  }
}

/** Safety net (housekeeping): cancels Pending bookings whose auto-cancel job was lost. */
@Injectable()
export class SweepPendingBookingsUseCase {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    private readonly autoCancel: AutoCancelBookingUseCase,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** How many it cancelled. One that loses a race is left to the next run. */
  async execute(): Promise<number> {
    let cancelled = 0;
    for (const id of await this.bookings.pendingPastDeadline(this.clock.now(), SWEEP_LIMIT)) {
      if (await this.autoCancel.execute(id).catch(lostRace)) cancelled += 1;
    }
    return cancelled;
  }
}
