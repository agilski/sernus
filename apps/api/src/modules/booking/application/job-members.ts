import { Inject, Injectable } from '@nestjs/common';
import { BOOKING_OPERATORS, type BookingOperators } from '../../../shared/application/access/booking-operators.port.js';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { BookingActor } from '../domain/booking.js';
import { BOOKING_TEAM, type BookingTeam } from './ports/booking-sources.port.js';

/** A member as the job sees them: `assigned` when they are the booking's operator now (dispatch's assignment). */
export interface JobActor {
  actor: BookingActor & { kind: 'member' };
  /** The booking's operator (member id), if any. */
  operatorMemberId: string | null;
}

/** Who does a booking's job, from providers' membership and dispatch's assignments (BOOKING_OPERATORS). */
@Injectable()
export class JobMembers {
  constructor(
    @Inject(BOOKING_TEAM) private readonly team: BookingTeam,
    @Inject(BOOKING_OPERATORS) private readonly operators: BookingOperators,
  ) {}

  async actorOf(member: MemberContext, bookingId: string): Promise<JobActor> {
    const [memberId, operators] = await Promise.all([this.team.memberIdOf(member.orgId, member.userId), this.operators.operatorsOf([bookingId])]);
    const operatorMemberId = operators.get(bookingId) ?? null;
    const assigned = memberId !== null && operatorMemberId === memberId;
    return { actor: { kind: 'member', userId: member.userId, orgId: member.orgId, role: member.role, assigned }, operatorMemberId };
  }
}
