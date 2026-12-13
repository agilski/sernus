import { Injectable } from '@nestjs/common';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { ConfirmBookingUseCase } from '../../booking/application/answer-booking.use-case.js';
import { BookingJobs } from '../../booking/application/booking-jobs.js';
import { TeamRoster } from '../../providers/application/team-roster.js';
import { AvailabilityService } from '../../scheduling/application/availability.service.js';
import { SlotHolds } from '../../scheduling/application/slot-holds.service.js';
import type { DispatchBookings, DispatchSlots, DispatchTeam } from '../application/ports/dispatch.ports.js';

@Injectable()
export class DispatchBookingsAdapter implements DispatchBookings {
  constructor(
    private readonly jobs: BookingJobs,
    private readonly confirmBooking: ConfirmBookingUseCase,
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

  candidates(orgId: string, job: { start: Date; end: Date; allDay: boolean; jobId: string }) {
    return this.availability.candidates(orgId, job);
  }
}

@Injectable()
export class DispatchTeamAdapter implements DispatchTeam {
  constructor(private readonly roster: TeamRoster) {}

  members(orgId: string) {
    return this.roster.members(orgId);
  }
}
