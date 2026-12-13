import { Module } from '@nestjs/common';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { AvailabilityService } from './application/availability.service.js';
import { ScheduleSources } from './application/ports/schedule-source.js';
import { SLOT_HOLD_REPOSITORY } from './application/ports/slot-hold.repository.js';
import { SlotHolds } from './application/slot-holds.service.js';
import { PrismaSlotHoldRepository } from './infrastructure/prisma-slot-hold.repository.js';
import { TEAM_COMMITMENTS } from './application/ports/team-commitments.port.js';
import { NoCommitmentsYet } from './infrastructure/no-commitments-yet.js';

/**
 * Scheduling bounded context.
 * Owns: availability (free hourly slots: working hours − closed dates − members' jobs − days off −
 *   held bookings, at least 2 hours ahead and within 30 days), member availability (one rule for
 *   slots and the assign pickers) and slot holds (scheduling.slot_holds: a booking's slot from
 *   Submit until it is declined, cancelled or auto-cancelled; each unassigned hold takes one member
 *   who takes jobs for its whole span).
 * Exports: AvailabilityService (the booking form's days and slots for a booking's length; card
 *   and profile summaries; candidates for the pickers), SlotHolds (hold under the business's
 *   advisory lock inside the caller's UnitOfWork; release) and ScheduleSources, which the providers
 *   module fills with hours, closed dates, days off and who takes jobs at start-up (providers
 *   imports scheduling, not the other way round).
 * Until bookings (Phase 6) exist, TeamCommitments is NoCommitmentsYet and nothing calls SlotHolds.
 * Publishes (outbox): SlotHeld, SlotReleased.
 * Postgres schema: scheduling.* (slot_holds; no other module reads it).
 *
 * Layers:
 *   domain/          entities, value objects, domain events — no NestJS imports
 *   application/     use cases and ports (interfaces) the domain needs
 *   infrastructure/  Prisma repositories and adapters implementing those ports
 *   presentation/    HTTP controllers and WebSocket gateways
 */
@Module({
  providers: [
    { provide: CLOCK, useValue: systemClock },
    ScheduleSources,
    { provide: TEAM_COMMITMENTS, useClass: NoCommitmentsYet },
    { provide: SLOT_HOLD_REPOSITORY, useClass: PrismaSlotHoldRepository },
    AvailabilityService,
    SlotHolds,
  ],
  exports: [AvailabilityService, ScheduleSources, SlotHolds],
})
export class SchedulingModule {}
