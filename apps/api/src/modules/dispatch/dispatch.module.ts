import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import type { BookingStatus } from '@sernus/contracts';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { BookingOperatorsRegistry } from '../../shared/infrastructure/access/booking-operators-registry.js';
import { JobTransfersRegistry } from '../../shared/infrastructure/access/job-transfers-registry.js';
import { OutboxHandlers } from '../../shared/infrastructure/outbox/outbox-handlers.js';
import { BookingModule } from '../booking/booking.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import {
  AcceptRescheduleWithOperatorUseCase,
  AssignPicUseCase,
  ConfirmWithOperatorUseCase,
  EndAssignmentsUseCase,
  JobTransfersService,
  OperatorCandidatesUseCase,
  ReassignOperatorUseCase,
} from './application/assign-operator.use-case.js';
import { ASSIGNMENT_REPOSITORY, DISPATCH_BOOKINGS, DISPATCH_SLOTS, DISPATCH_TEAM, type AssignmentRepository } from './application/ports/dispatch.ports.js';
import { DispatchBookingsAdapter, DispatchSlotsAdapter, DispatchTeamAdapter } from './infrastructure/adapters.js';
import { PrismaAssignmentRepository } from './infrastructure/prisma-assignment.repository.js';
import { DispatchController } from './presentation/dispatch.controller.js';

/**
 * Dispatch bounded context.
 * Owns: who does a booking's job (operator assignments, roadmap 6.4; a quote job's person in
 * charge, 12.4: from Booked until Finished, pinned to every day still to come): confirm with an operator (the booking's confirm, the slot hold pinned to the
 * member and the assignment in one transaction; no confirm without an operator free then),
 * reassign until the job starts, accepting a reschedule request with an operator free at the new
 * time (6.6: the booking's accept, the hold moved to that member and any hand-over together), the
 * assign picker (also at a request's time), and moving a removed member's jobs.
 * Publishes: OperatorAssigned (ids and the reason: confirmed, reassigned, member_removed, rescheduled),
 * PicAssigned (the same ids; reason assigned, changed or member_removed).
 * Reacts to: BookingStatusChanged ('dispatch.end-assignments': a cancelled, completed or expired
 * booking's assignment ends).
 * Postgres schema: dispatch.* (assignments; no other module reads it).
 * Uses: ConfirmBookingUseCase, AcceptRescheduleUseCase and BookingJobs (booking), SlotHolds and AvailabilityService
 * (scheduling), TeamRoster (providers).
 * Fills: JOB_TRANSFERS (a member's jobs, for removing them) for providers, and BOOKING_OPERATORS
 * (who does each booking's job, a member's jobs) for booking's reads.
 */
@Module({
  imports: [BookingModule, SchedulingModule, ProvidersModule],
  controllers: [DispatchController],
  providers: [
    ConfirmWithOperatorUseCase,
    AcceptRescheduleWithOperatorUseCase,
    ReassignOperatorUseCase,
    AssignPicUseCase,
    OperatorCandidatesUseCase,
    JobTransfersService,
    EndAssignmentsUseCase,
    { provide: CLOCK, useValue: systemClock },
    { provide: ASSIGNMENT_REPOSITORY, useClass: PrismaAssignmentRepository },
    { provide: DISPATCH_BOOKINGS, useClass: DispatchBookingsAdapter },
    { provide: DISPATCH_SLOTS, useClass: DispatchSlotsAdapter },
    { provide: DISPATCH_TEAM, useClass: DispatchTeamAdapter },
  ],
})
export class DispatchModule implements OnModuleInit {
  constructor(
    private readonly registry: JobTransfersRegistry,
    private readonly transfers: JobTransfersService,
    private readonly handlers: OutboxHandlers,
    private readonly endAssignments: EndAssignmentsUseCase,
    private readonly operators: BookingOperatorsRegistry,
    @Inject(ASSIGNMENT_REPOSITORY) private readonly assignments: AssignmentRepository,
  ) {}

  onModuleInit(): void {
    this.registry.use(this.transfers);
    this.operators.use({
      operatorsOf: (bookingIds) => this.assignments.operatorsOf(bookingIds),
      jobsOf: (orgId, memberId, since) => this.assignments.jobsOf(orgId, memberId, since),
    });
    this.handlers.on<{ bookingId: string; to: BookingStatus }>('BookingStatusChanged', 'dispatch.end-assignments', ({ payload, occurredAt }) =>
      this.endAssignments.execute(payload, new Date(occurredAt)),
    );
  }
}
