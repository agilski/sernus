import { Inject, Injectable } from '@nestjs/common';
import { appointmentReminderAt, depositReminderTimes, picReminderTimes, pendingDeadline, pendingReminderTimes, quoteDeadline, quoteReminderAt, type BookingStatus, type BookingType } from '@sernus/contracts';
import { BOOKING_OPERATORS, type BookingOperators } from '../../../shared/application/access/booking-operators.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError } from '../../../shared/domain/errors.js';
import type { Booking } from '../domain/booking.js';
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

/** A quote request's jobs (12.1): one reminder 12 hours before the first date (none when asked later) and the auto-cancel 6 hours before. */
const addQuoteTimers = async (queue: BookingTimerQueue, bookingId: string, startsAt: Date, submittedAt: Date) => {
  const reminder = quoteReminderAt(submittedAt, startsAt);
  if (reminder) await queue.add('reminder', bookingId, reminder, startsAt.toISOString());
  await queue.add('auto-cancel', bookingId, quoteDeadline(startsAt));
};

/**
 * On BookingCreated: the auto-cancel job at 1 hour before the start and a reminder every 2 hours
 * before it (a quote request's: see `addQuoteTimers`). Each job re-checks the booking when it runs,
 * so jobs left behind by a confirm, a quote or a cancel do nothing.
 */
@Injectable()
export class ScheduleBookingTimersUseCase {
  constructor(@Inject(BOOKING_TIMER_QUEUE) private readonly queue: BookingTimerQueue) {}

  async execute(input: { bookingId: string; type: BookingType; startsAt: Date; submittedAt: Date }): Promise<void> {
    if (input.type === 'quote') return addQuoteTimers(this.queue, input.bookingId, input.startsAt, input.submittedAt);
    const forStart = input.startsAt.toISOString();
    for (const at of pendingReminderTimes(input.submittedAt, input.startsAt)) await this.queue.add('reminder', input.bookingId, at, forStart);
    await this.queue.add('auto-cancel', input.bookingId, pendingDeadline(input.startsAt));
  }
}

/**
 * On QuoteBriefEdited (12.1): new dates move the auto-cancel and add a reminder for the new first date
 * (the old reminder finds the start changed and does nothing). The same dates change nothing.
 */
@Injectable()
export class QuoteBriefTimersUseCase {
  constructor(@Inject(BOOKING_TIMER_QUEUE) private readonly queue: BookingTimerQueue) {}

  async onEdited(payload: { bookingId: string; startsAt: string; datesChanged: boolean }, at: Date): Promise<void> {
    if (!payload.datesChanged) return;
    await this.queue.remove('auto-cancel', payload.bookingId);
    await addQuoteTimers(this.queue, payload.bookingId, new Date(payload.startsAt), at);
  }
}

/**
 * On BookingStatusChanged: a booking that left Pending (confirmed, declined, cancelled), or a quote
 * request that left Quote requested (quote sent, declined, withdrawn), drops its auto-cancel job. Reminders are left to run and find it no longer Pending (they do nothing).
 */
@Injectable()
export class ClearBookingTimersUseCase {
  constructor(@Inject(BOOKING_TIMER_QUEUE) private readonly queue: BookingTimerQueue) {}

  async execute(change: { bookingId: string; from: BookingStatus | null; to: BookingStatus }): Promise<void> {
    const waited = change.from === 'pending' || change.from === 'quote_requested';
    if (waited && change.to !== change.from) await this.queue.remove('auto-cancel', change.bookingId);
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

/**
 * The appointment reminder (10.2): a standard booking confirmed, or moved while Booked, gets one job 2
 * hours before its start, for that start (a later move adds its own; the old one finds the time
 * changed). None once that time has passed (confirmed less than 2 hours ahead).
 */
@Injectable()
export class AppointmentTimersUseCase {
  constructor(
    @Inject(BOOKING_TIMER_QUEUE) private readonly queue: BookingTimerQueue,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async onStatusChanged(change: { bookingId: string; type: BookingType; from: BookingStatus | null; to: BookingStatus }): Promise<void> {
    if (change.type !== 'standard' || change.from !== 'pending' || change.to !== 'booked') return;
    const booking = await this.bookings.get(change.bookingId);
    if (booking) await this.add(change.bookingId, booking.snapshot().startsAt);
  }

  async onRescheduled(payload: { bookingId: string; status: BookingStatus; to: { startsAt: string } }): Promise<void> {
    if (payload.status === 'booked') await this.add(payload.bookingId, new Date(payload.to.startsAt));
  }

  private async add(bookingId: string, startsAt: Date): Promise<void> {
    const at = appointmentReminderAt(startsAt);
    if (at > this.clock.now()) await this.queue.add('appointment', bookingId, at, startsAt.toISOString());
  }
}

/** The appointment reminder job: tells the customer and the member on the job the start is near. */
@Injectable()
export class RemindAppointmentUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** False when the booking is gone, its time changed since the job was added, or it isn't Booked any more. */
  async execute(bookingId: string, forStart: string): Promise<boolean> {
    const booking = await this.bookings.get(bookingId);
    if (!booking || booking.snapshot().startsAt.toISOString() !== forStart) return false;
    if (!booking.remindAppointment({ now: this.clock.now() })) return false;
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

/** On QuoteSent (12.2): one expiry job per revision at its expiry. */
@Injectable()
export class QuoteTimersUseCase {
  constructor(@Inject(BOOKING_TIMER_QUEUE) private readonly queue: BookingTimerQueue) {}

  async onSent(payload: { bookingId: string; revision: number; expiresAt: string }): Promise<void> {
    await this.queue.add('quote-expiry', payload.bookingId, new Date(payload.expiresAt), String(payload.revision));
  }
}

/** The expiry job: the quote it was added for (`revision`), still not accepted at its expiry, becomes Expired. */
@Injectable()
export class ExpireQuoteUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** False when there was nothing to do (gone, accepted, revised since, or not due). A lost race throws (409). */
  async execute(bookingId: string, revision?: string): Promise<boolean> {
    const booking = await this.bookings.get(bookingId);
    if (!booking) return false;
    if (revision !== undefined && String(booking.snapshot().quote?.revision) !== revision) return false;
    if (!booking.expireQuote({ now: this.clock.now() })) return false;
    await this.store.save(booking);
    return true;
  }
}

/** Safety net (housekeeping): expires sent quotes whose expiry job was lost. */
@Injectable()
export class SweepExpiredQuotesUseCase {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    private readonly expire: ExpireQuoteUseCase,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<number> {
    let expired = 0;
    for (const id of await this.bookings.quotesPastExpiry(this.clock.now(), SWEEP_LIMIT)) {
      if (await this.expire.execute(id).catch(lostRace)) expired += 1;
    }
    return expired;
  }
}

/** On DepositDue (12.3): the deadline job and the customer's reminders (12 and 2 hours before), each for that deadline. */
@Injectable()
export class DepositTimersUseCase {
  constructor(
    @Inject(BOOKING_TIMER_QUEUE) private readonly queue: BookingTimerQueue,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async onDue(payload: { bookingId: string; dueBy: string }): Promise<void> {
    const dueBy = new Date(payload.dueBy);
    for (const at of depositReminderTimes(this.clock.now(), dueBy)) await this.queue.add('deposit-reminder', payload.bookingId, at, payload.dueBy);
    await this.queue.add('deposit-expiry', payload.bookingId, dueBy, payload.dueBy);
  }
}

/** The deposit is still due by this deadline (a rejection moves it; a newer deadline's jobs replace these). */
const stillDueBy = (booking: Booking | null, dueBy?: string): booking is Booking => {
  const d = booking?.snapshot().deposit;
  return !!booking && (dueBy === undefined || d?.dueBy.toISOString() === dueBy);
};

/** The deadline job: a deposit still unpaid with no proof waiting → Cancelled, its days freed, together. */
@Injectable()
export class ExpireDepositUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(BOOKING_SLOTS) private readonly slots: BookingSlots,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** False when there was nothing to do (paid, a proof waits, another deadline, or not due). A lost race throws (409). */
  execute(bookingId: string, dueBy?: string): Promise<boolean> {
    return this.uow.run(async () => {
      const booking = await this.bookings.get(bookingId);
      if (!stillDueBy(booking, dueBy) || !booking.expireDeposit({ now: this.clock.now() })) return false;
      await this.store.save(booking);
      await this.slots.release(bookingId, 'auto_cancelled');
      return true;
    });
  }
}

/** A deposit reminder job: tells the customer the deposit is still due (notifications sends it). */
@Injectable()
export class RemindDepositUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(bookingId: string, dueBy: string): Promise<boolean> {
    const booking = await this.bookings.get(bookingId);
    if (!stillDueBy(booking, dueBy) || !booking.remindDeposit({ now: this.clock.now() })) return false;
    await this.store.announce(booking);
    return true;
  }
}

/** Safety net (housekeeping): cancels unpaid deposits whose deadline job was lost. */
@Injectable()
export class SweepDepositsUseCase {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    private readonly expire: ExpireDepositUseCase,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<number> {
    let cancelled = 0;
    for (const id of await this.bookings.depositsPastDue(this.clock.now(), SWEEP_LIMIT)) {
      if (await this.expire.execute(id).catch(lostRace)) cancelled += 1;
    }
    return cancelled;
  }
}

/** On a quote job reaching Booked (accepted, or its deposit confirmed; 12.4): the PIC reminders 24 and 2 hours before its first day, for that start. */
@Injectable()
export class PicTimersUseCase {
  constructor(
    @Inject(BOOKING_TIMER_QUEUE) private readonly queue: BookingTimerQueue,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async onStatusChanged(change: { bookingId: string; type: BookingType; from: BookingStatus | null; to: BookingStatus }): Promise<void> {
    if (change.type !== 'quote' || change.to !== 'booked') return;
    const booking = await this.bookings.get(change.bookingId);
    if (!booking) return;
    const { startsAt } = booking.snapshot();
    for (const at of picReminderTimes(startsAt, this.clock.now())) await this.queue.add('pic-reminder', change.bookingId, at, startsAt.toISOString());
  }
}

/** The PIC reminder job: tells the Owner and Admins a quote job still has nobody in charge (notifications sends it). */
@Injectable()
export class RemindPicUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(BOOKING_OPERATORS) private readonly operators: BookingOperators,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** False when the booking is gone, its start changed, it isn't Booked any more, or someone is in charge. */
  async execute(bookingId: string, forStart: string): Promise<boolean> {
    const booking = await this.bookings.get(bookingId);
    if (!booking || booking.snapshot().startsAt.toISOString() !== forStart) return false;
    const hasPic = (await this.operators.operatorsOf([bookingId])).has(bookingId);
    if (!booking.remindPic({ now: this.clock.now(), hasPic })) return false;
    await this.store.announce(booking);
    return true;
  }
}
