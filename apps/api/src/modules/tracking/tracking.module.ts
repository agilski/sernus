import { Module } from '@nestjs/common';

/**
 * Tracking bounded context.
 * Owns: Location sessions and points during On the way.
 * Publishes: TrackingStarted, LocationUpdated.
 * Postgres schema: tracking.* (no other module reads these tables).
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
export class TrackingModule {}
