import { Module } from '@nestjs/common';

/**
 * Scheduling bounded context.
 * Owns: Working hours, slot capacity, temporary slot holds.
 * Publishes: SlotHeld, SlotReleased.
 * Postgres schema: scheduling.* (no other module reads these tables).
 *
 * Layers:
 *   domain/          entities, value objects, domain events — no NestJS imports
 *   application/     use cases and ports (interfaces) the domain needs
 *   infrastructure/  Prisma repositories and adapters implementing those ports
 *   presentation/    HTTP controllers and WebSocket gateways
 */
@Module({
  imports: [],
  controllers: [],
  providers: [],
  exports: [],
})
export class SchedulingModule {}
