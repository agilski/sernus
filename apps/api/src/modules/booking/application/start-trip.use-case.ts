import { Inject, Injectable } from '@nestjs/common';
import type { BookingChange, StartTripRequest } from '@sernus/contracts';
import { BOOKING_OPERATORS, type BookingOperators } from '../../../shared/application/access/booking-operators.port.js';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_TEAM, type BookingTeam } from './ports/booking-sources.port.js';

/** What tracking needs to open a trip's session: whose trip, and where it goes (the booking's pin). */
export interface Trip {
  bookingId: string;
  orgId: string;
  customerId: string;
  operatorMemberId: string;
  operatorUserId: string;
  destination: { lat: number; lng: number };
  startsAt: Date;
}

/**
 * Booked → On the way by the member assigned to the job, from 2 hours before the start (exported
 * for tracking, which owns the route). `open` runs after the save in the same unit of work, so the
 * booking, its tracking session and the first point commit together or not at all.
 */
@Injectable()
export class StartTripUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_TEAM) private readonly team: BookingTeam,
    @Inject(BOOKING_OPERATORS) private readonly operators: BookingOperators,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(member: MemberContext, bookingId: string, body: Pick<StartTripRequest, 'version'>, open: (trip: Trip) => Promise<void>): Promise<BookingChange> {
    return this.uow.run(async () => {
      const booking = await this.store.forChange(bookingId, member.orgId, body.version);
      const [memberId, operators] = await Promise.all([this.team.memberIdOf(member.orgId, member.userId), this.operators.operatorsOf([bookingId])]);
      const operatorMemberId = operators.get(bookingId) ?? null;
      const assigned = memberId !== null && operatorMemberId === memberId;
      booking.startTrip({ actor: { kind: 'member', ...member, assigned }, now: this.clock.now() });
      await this.store.save(booking);
      const b = booking.snapshot();
      // startTrip refuses anyone but the assigned member, so both ids are set here.
      const trip: Trip = {
        bookingId: b.id,
        orgId: b.orgId,
        customerId: b.customerId,
        operatorMemberId: operatorMemberId!,
        operatorUserId: member.userId,
        destination: { lat: b.address.lat, lng: b.address.lng },
        startsAt: b.startsAt,
      };
      await open(trip);
      return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId: trip.operatorMemberId };
    });
  }
}
