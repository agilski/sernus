import { Inject, Injectable } from '@nestjs/common';
import {
  pendingDeadline,
  pendingReminderTimes,
  type AcceptRescheduleRequest,
  type DeclineRescheduleRequest,
  type RescheduleBookingRequest,
  type RescheduleResult,
  type WithdrawRescheduleRequest,
} from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import type { Booking, BookingActor, BookingRescheduled, BookingTime, RescheduleRequest, RescheduleRequested } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';
import { BOOKING_SLOTS, type BookingSlots, type HoldTime } from './ports/booking-sources.port.js';
import { BOOKING_TIMER_QUEUE, type BookingTimerQueue } from './ports/booking-timers.port.js';

const HOUR_MS = 3_600_000;
const SWEEP_LIMIT = 100;
const slotTaken = () => new RuleViolationError('SLOT_TAKEN', 'Nobody is free at this time');
const notOffered = () => new RuleViolationError('SLOT_NOT_OFFERED', 'This time can’t be booked');
const asMember = ({ userId, orgId, role }: MemberContext): BookingActor => ({ kind: 'member', userId, orgId, role, assigned: false });

const requestView = (r: RescheduleRequest): NonNullable<RescheduleResult['reschedule']> => ({
  id: r.id,
  status: r.status,
  startsAt: r.startsAt.toISOString(),
  endsAt: r.endsAt.toISOString(),
  allDay: r.allDay,
  requestedAt: r.requestedAt.toISOString(),
  answerBy: r.answerBy.toISOString(),
  decidedAt: r.decidedAt?.toISOString() ?? null,
  reason: r.reason,
});

/** The booking after a saved reschedule step (the stored version is one more than the loaded one). */
const resultOf = (booking: Booking, request: RescheduleRequest | null): RescheduleResult => {
  const b = booking.snapshot();
  return {
    id: b.id,
    status: b.status,
    version: b.version + 1,
    startsAt: b.startsAt.toISOString(),
    endsAt: b.endsAt.toISOString(),
    allDay: b.allDay,
    reschedule: request ? requestView(request) : null,
  };
};

/**
 * The customer's new time (C03 Reschedule). Pending (RC-01): the booking and its hold move
 * together (the booking row first, then the business's slot lock, the order every change uses).
 * Booked (RC-02): a request the provider answers; the new time is checked free but not held
 * (decided 2026-12-14), and accepting checks it again. Same length for a booking by the hour; a
 * full-day booking moves to another day from its opening to its closing.
 */
@Injectable()
export class RescheduleBookingUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_SLOTS) private readonly slots: BookingSlots,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(user: AuthUser, bookingId: string, body: RescheduleBookingRequest): Promise<RescheduleResult> {
    return this.uow.run(async () => {
      const booking = await this.store.forCustomerChange(bookingId, user.userId, body.version);
      const actor: BookingActor = { kind: 'customer', userId: user.userId };
      const now = this.clock.now();
      const { hold, time } = await this.timeOf(booking, body);
      if (booking.snapshot().status === 'booked') {
        booking.requestReschedule({ actor, now, id: newId(), time });
        const verdict = await this.slots.check(bookingId, hold);
        if (verdict === 'taken') throw slotTaken();
        if (verdict !== 'free') throw notOffered();
        const request = booking.reschedule();
        await this.store.save(booking);
        return resultOf(booking, request);
      }
      booking.changeTime({ actor, now, time });
      await this.store.save(booking);
      const moved = await this.slots.move(bookingId, hold);
      if (moved === 'taken') throw slotTaken();
      if (moved !== 'moved') throw notOffered();
      return resultOf(booking, null);
    });
  }

  private async timeOf(booking: Booking, body: RescheduleBookingRequest): Promise<{ hold: HoldTime; time: BookingTime }> {
    const b = booking.snapshot();
    if (b.allDay) {
      if (!body.date) throw notOffered();
      const opening = await this.slots.openingOn(b.orgId, body.date);
      if (!opening) throw notOffered();
      return { hold: { date: body.date, allDay: true }, time: { startsAt: opening.opens, endsAt: opening.closes, allDay: true } };
    }
    if (!body.start) throw notOffered();
    const start = new Date(body.start);
    const hours = Math.round((b.endsAt.getTime() - b.startsAt.getTime()) / HOUR_MS);
    return { hold: { start, hours }, time: { startsAt: start, endsAt: new Date(start.getTime() + hours * HOUR_MS), allDay: false } };
  }
}

/** The customer takes back their waiting request; they may ask again while still allowed. */
@Injectable()
export class WithdrawRescheduleUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(user: AuthUser, bookingId: string, body: WithdrawRescheduleRequest): Promise<RescheduleResult> {
    const booking = await this.store.forCustomerChange(bookingId, user.userId, body.version);
    const request = booking.withdrawReschedule({ actor: { kind: 'customer', userId: user.userId }, now: this.clock.now() });
    await this.store.save(booking);
    return resultOf(booking, request);
  }
}

/** RC-04: the Owner or an Admin declines with a reason the customer sees; the original time stays. */
@Injectable()
export class DeclineRescheduleUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: MemberContext, bookingId: string, body: DeclineRescheduleRequest): Promise<RescheduleResult> {
    const booking = await this.store.forChange(bookingId, member.orgId, body.version);
    const request = booking.declineReschedule({ actor: asMember(member), now: this.clock.now(), reason: body.reason });
    await this.store.save(booking);
    return resultOf(booking, request);
  }
}

/**
 * RC-03: the Owner or an Admin accepts until 1 hour before the current start (exported for
 * dispatch, which owns the route: accepting picks an operator free at the new time). `pin` runs
 * after the save in the same unit of work and moves the hold to that operator, so a refusal rolls
 * the accept back and the request keeps waiting.
 */
@Injectable()
export class AcceptRescheduleUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(
    member: MemberContext,
    bookingId: string,
    body: Pick<AcceptRescheduleRequest, 'version'>,
    pin: (orgId: string, time: BookingTime) => Promise<void> = async () => {},
  ): Promise<RescheduleResult> {
    return this.uow.run(async () => {
      const booking = await this.store.forChange(bookingId, member.orgId, body.version);
      const request = booking.acceptReschedule({ actor: asMember(member), now: this.clock.now() });
      await this.store.save(booking);
      const { orgId, startsAt, endsAt, allDay } = booking.snapshot();
      await pin(orgId, { startsAt, endsAt, allDay });
      return resultOf(booking, request);
    });
  }
}

/** RC-05: the expiry job closes a request still waiting at its answer time; the original time stays. */
@Injectable()
export class ExpireRescheduleUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** False when there was nothing to do (gone, answered, or not due). A lost race throws (409). */
  async execute(bookingId: string, requestId: string): Promise<boolean> {
    const booking = await this.bookings.get(bookingId);
    if (!booking?.expireReschedule({ now: this.clock.now(), requestId })) return false;
    await this.store.save(booking);
    return true;
  }
}

/** Safety net (housekeeping): expires waiting requests whose job was lost. */
@Injectable()
export class SweepReschedulesUseCase {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    private readonly expire: ExpireRescheduleUseCase,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<number> {
    let expired = 0;
    for (const { bookingId, requestId } of await this.bookings.reschedulesPastAnswer(this.clock.now(), SWEEP_LIMIT)) {
      const done = await this.expire.execute(bookingId, requestId).catch((error: unknown) => {
        if (error instanceof ConflictError) return false;
        throw error;
      });
      if (done) expired += 1;
    }
    return expired;
  }
}

/**
 * Timer jobs for reschedules. On RescheduleRequested: the expiry job at its answer time. On
 * BookingRescheduled of a Pending booking: the auto-cancel job moves to 1 hour before the new start
 * and new reminders are added for it (the old ones find the start changed and do nothing).
 */
@Injectable()
export class RescheduleTimersUseCase {
  constructor(@Inject(BOOKING_TIMER_QUEUE) private readonly queue: BookingTimerQueue) {}

  async onRequested(payload: Pick<RescheduleRequested['payload'], 'bookingId' | 'requestId' | 'answerBy'>): Promise<void> {
    await this.queue.add('reschedule-expiry', payload.bookingId, new Date(payload.answerBy), payload.requestId);
  }

  async onRescheduled(payload: Pick<BookingRescheduled['payload'], 'bookingId' | 'status'> & { to: Pick<BookingRescheduled['payload']['to'], 'startsAt'> }, at: Date): Promise<void> {
    if (payload.status !== 'pending') return;
    const startsAt = new Date(payload.to.startsAt);
    for (const time of pendingReminderTimes(at, startsAt)) await this.queue.add('reminder', payload.bookingId, time, payload.to.startsAt);
    await this.queue.remove('auto-cancel', payload.bookingId);
    await this.queue.add('auto-cancel', payload.bookingId, pendingDeadline(startsAt));
  }
}
