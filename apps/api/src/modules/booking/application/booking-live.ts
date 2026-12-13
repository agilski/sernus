import { Inject, Injectable } from '@nestjs/common';
import { rooms, SocketEvent, type BookingStatus, type BookingUpdate } from '@sernus/contracts';
import { BOOKING_OPERATORS, type BookingOperators } from '../../../shared/application/access/booking-operators.port.js';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { REALTIME, type Realtime } from '../../../shared/application/realtime.port.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';
import { BOOKING_TEAM, type BookingTeam } from './ports/booking-sources.port.js';

/** Who is asking: the account and, for staff, their team membership (null outside a team). */
export interface Viewer {
  user: AuthUser;
  member: MemberContext | null;
}

/** BookingStatusChanged as it comes from the outbox (changeId is missing on events saved before 7.1). */
export interface StatusChangedPayload {
  changeId?: string;
  bookingId: string;
  orgId: string;
  customerId: string;
  from: BookingStatus | null;
  to: BookingStatus;
}

/**
 * Bookings live (roadmap 7.1). Exported for the socket gateway: who may join `booking:{id}` (its
 * customer, the business's Owner and Admins, the member assigned to the job). Status changes go to
 * the booking's room, the business's room (Owner and Admins) and the customer's own room.
 */
@Injectable()
export class BookingLive {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(BOOKING_TEAM) private readonly team: BookingTeam,
    @Inject(BOOKING_OPERATORS) private readonly operators: BookingOperators,
    @Inject(REALTIME) private readonly realtime: Realtime,
  ) {}

  async canWatch(viewer: Viewer, bookingId: string): Promise<boolean> {
    const b = (await this.bookings.get(bookingId))?.snapshot();
    if (!b) return false;
    if (viewer.user.kind === 'customer') return b.customerId === viewer.user.userId;
    const m = viewer.member;
    if (!m || m.orgId !== b.orgId) return false;
    if (m.role === 'owner' || m.role === 'admin') return true;
    const [memberId, assigned] = await Promise.all([this.team.memberIdOf(m.orgId, m.userId), this.operators.operatorsOf([bookingId])]);
    return memberId !== null && assigned.get(bookingId) === memberId;
  }

  statusChanged(p: StatusChangedPayload, at: Date): void {
    if (!p.changeId) return;
    const update: BookingUpdate = { id: p.changeId, bookingId: p.bookingId, from: p.from, to: p.to, at: at.toISOString() };
    this.realtime.emit([rooms.booking(p.bookingId), rooms.org(p.orgId), rooms.user(p.customerId)], SocketEvent.BookingStatusChanged, update);
  }
}
