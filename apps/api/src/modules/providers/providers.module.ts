import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { MEMBERSHIP_LOOKUP } from '../../shared/application/access/membership-lookup.port.js';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { GetBusinessUseCase, GetSetupChecklistUseCase, StartBusinessUseCase } from './application/business.use-case.js';
import { PROVIDER_ORG_REPOSITORY } from './application/ports/provider-org.repository.js';
import { SETUP_FACTS } from './application/ports/setup-facts.port.js';
import { ModuleSetupFacts } from './infrastructure/module-setup-facts.js';
import { PrismaMembershipLookup, PrismaProviderOrgRepository } from './infrastructure/prisma-provider-org.repository.js';
import { BusinessController } from './presentation/business.controller.js';
import { MemberGuard } from './presentation/member.guard.js';

/**
 * Providers bounded context.
 * Owns: provider businesses (provider_orgs) and their members (provider_members, one active team
 *   per staff account); later service areas, payment methods, owner KTP, hours, invites.
 * Routes: POST/GET /provider/business (start a draft business as its Owner, read it),
 *   GET /provider/setup (the 9-step setup checklist, derived from each step's data).
 * Publishes: ProviderApproved, MemberAdded (later phases).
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
  controllers: [BusinessController],
  providers: [
    { provide: CLOCK, useValue: systemClock },
    { provide: MEMBERSHIP_LOOKUP, useClass: PrismaMembershipLookup },
    { provide: PROVIDER_ORG_REPOSITORY, useClass: PrismaProviderOrgRepository },
    { provide: SETUP_FACTS, useClass: ModuleSetupFacts },
    StartBusinessUseCase,
    GetBusinessUseCase,
    GetSetupChecklistUseCase,
    // Runs after the identity module's auth guard (DOMAIN_MODULES order); fails closed if not.
    { provide: APP_GUARD, useClass: MemberGuard },
  ],
  exports: [MEMBERSHIP_LOOKUP],
})
export class ProvidersModule {}
