import { Injectable } from '@nestjs/common';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { ConfirmBookingUseCase } from '../../booking/application/answer-booking.use-case.js';
import { BookingJobs } from '../../booking/application/booking-jobs.js';
import { AcceptRescheduleUseCase } from '../../booking/application/reschedule-booking.use-case.js';
import { TeamRoster } from '../../providers/application/team-roster.js';
import { AvailabilityService } from '../../scheduling/application/availability.service.js';
import { SlotHolds } from '../../scheduling/application/slot-holds.service.js';
import type { DispatchBookings, DispatchSlots, DispatchTeam, JobTime, MoveResult } from '../application/ports/dispatch.ports.js';

const HOUR_MS = 3_600_000;

@Injectable()
export class DispatchBookingsAdapter implements DispatchBookings {
  constructor(
    private readonly jobs: BookingJobs,
    private readonly confirmBooking: ConfirmBookingUseCase,
    private readonly acceptBookingReschedule: AcceptRescheduleUseCase,
  ) {}

  job(bookingId: string, orgId: string, seenVersion?: number) {
    return this.jobs.job(bookingId, orgId, seenVersion);
  }

  statuses(bookingIds: readonly string[]) {
    return this.jobs.statuses(bookingIds);
  }

  confirm(member: MemberContext, bookingId: string, version: number, pin: () => Promise<void>) {
    return this.confirmBooking.execute(member, bookingId, { version }, pin);
  }

  acceptReschedule(member: MemberContext, bookingId: string, version: number, pin: (orgId: string, time: JobTime) => Promise<void>) {
    return this.acceptBookingReschedule.execute(member, bookingId, { version }, pin);
  }
}

@Injectable()
export class DispatchSlotsAdapter implements DispatchSlots {
  constructor(
    private readonly holds: SlotHolds,
    private readonly availability: AvailabilityService,
  ) {}

  assign(bookingId: string, memberId: string) {
    return this.holds.assign(bookingId, memberId);
  }

  /** The booking keeps a full day as opening to closing; scheduling takes the business's local date. */
  async move(bookingId: string, orgId: string, time: JobTime, memberId: string): Promise<MoveResult> {
    if (!time.allDay) return this.holds.move(bookingId, { start: time.startsAt, hours: Math.round((time.endsAt.getTime() - time.startsAt.getTime()) / HOUR_MS) }, memberId);
    const date = await this.availability.dateOf(orgId, time.startsAt);
    return date ? this.holds.move(bookingId, { date, allDay: true }, memberId) : { result: 'not_offered' };
  }

  candidates(orgId: string, job: { start: Date; end: Date; allDay: boolean; jobId: string }) {
    return this.availability.candidates(orgId, job);
  }

  assignDays(bookingId: string, memberId: string) {
    return this.holds.assignDays(bookingId, memberId);
  }

  dayCandidates(orgId: string, bookingId: string) {
    return this.availability.dayCandidates(orgId, bookingId);
  }
}

@Injectable()
export class DispatchTeamAdapter implements DispatchTeam {
  constructor(private readonly roster: TeamRoster) {}

  members(orgId: string) {
    return this.roster.members(orgId);
  }
}
