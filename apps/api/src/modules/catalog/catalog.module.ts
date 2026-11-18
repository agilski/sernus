import { Module } from '@nestjs/common';

/**
 * Catalog bounded context.
 * Owns: Categories (AC, Architect, CCTV, Promotion), service listings, price ranges.
 * Publishes: ListingChanged.
 * Postgres schema: catalog.* (no other module reads these tables).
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
export class CatalogModule {}
