import { Module } from '@nestjs/common';

/**
 * Providers bounded context.
 * Owns: Provider organizations, members and roles, service areas, bank and QRIS details.
 * Publishes: ProviderApproved, MemberAdded.
 * Postgres schema: providers.* (no other module reads these tables).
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
export class ProvidersModule {}
