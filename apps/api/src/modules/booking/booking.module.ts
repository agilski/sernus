import { Module } from '@nestjs/common';

/**
 * Booking bounded context.
 * Owns: Booking aggregate, reference number, state machine, reschedule and cancel rules.
 * Publishes: BookingCreated, BookingStatusChanged.
 * Postgres schema: booking.* (no other module reads these tables).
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
export class BookingModule {}
