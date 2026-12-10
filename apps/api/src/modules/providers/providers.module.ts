import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { MEMBERSHIP_LOOKUP } from '../../shared/application/access/membership-lookup.port.js';
import { NoMembershipsYet } from './infrastructure/no-memberships-yet.js';
import { MemberGuard } from './presentation/member.guard.js';

/**
 * Providers bounded context.
 * Owns: Provider organizations, members and roles, service areas, bank and QRIS details.
 * Publishes: ProviderApproved, MemberAdded.
 * Provides: the member guard (org and role from the membership on every provider request, for
 *   `@MemberRoute()` / `@MemberCan()` routes) and MEMBERSHIP_LOOKUP.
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
  providers: [
    { provide: MEMBERSHIP_LOOKUP, useClass: NoMembershipsYet },
    // Runs after the identity module's auth guard (DOMAIN_MODULES order); fails closed if not.
    { provide: APP_GUARD, useClass: MemberGuard },
  ],
  exports: [MEMBERSHIP_LOOKUP],
})
export class ProvidersModule {}
