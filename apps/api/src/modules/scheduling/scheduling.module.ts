import { Module } from '@nestjs/common';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { AvailabilityService } from './application/availability.service.js';
import { ScheduleSources } from './application/ports/schedule-source.js';
import { TEAM_COMMITMENTS } from './application/ports/team-commitments.port.js';
import { NoCommitmentsYet } from './infrastructure/no-commitments-yet.js';

/**
 * Scheduling bounded context.
 * Owns: availability (free hourly slots: working hours − closed dates − members' jobs − days off,
 *   at least 2 hours ahead and within 30 days); later member availability (5.2), days off (5.3)
 *   and temporary slot holds (5.4).
 * Exports: AvailabilityService (the booking form's days and slots; card and profile summaries)
 *   and ScheduleSources, which the providers module fills with hours, closed dates and who takes
 *   jobs at start-up (providers imports scheduling, not the other way round).
 * Until bookings (Phase 6) and days off (5.3) exist, TeamCommitments is NoCommitmentsYet.
 * Publishes: SlotHeld, SlotReleased (5.4).
 * Postgres schema: scheduling.* (no tables yet; no other module reads them).
 *
 * Layers:
 *   domain/          entities, value objects, domain events — no NestJS imports
 *   application/     use cases and ports (interfaces) the domain needs
 *   infrastructure/  Prisma repositories and adapters implementing those ports
 *   presentation/    HTTP controllers and WebSocket gateways
 */
@Module({
  providers: [{ provide: CLOCK, useValue: systemClock }, ScheduleSources, { provide: TEAM_COMMITMENTS, useClass: NoCommitmentsYet }, AvailabilityService],
  exports: [AvailabilityService, ScheduleSources],
})
export class SchedulingModule {}
