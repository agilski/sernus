import { Module } from '@nestjs/common';
import { BookingModule } from '../booking/booking.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { RealtimeGateway } from './presentation/realtime.gateway.js';

/**
 * Messaging bounded context.
 * Owns: the apps' socket (7.1, RealtimeGateway: log in with the access token, rooms user, session,
 * org for the Owner and Admins, booking after BookingLive's access check; a minute's re-check of
 * sessions, memberships and jobs). Chat comes in 7.2: one thread per customer and provider org.
 * Publishes: MessageSent (7.2).
 * Uses: identity's AuthenticateUseCase and SessionStatus, booking's BookingLive, MEMBERSHIP_LOOKUP.
 * Postgres schema: messaging.* (no other module reads these tables).
 *
 * Layers:
 *   domain/          entities, value objects, domain events — no NestJS imports
 *   application/     use cases and ports (interfaces) the domain needs
 *   infrastructure/  Prisma repositories and adapters implementing those ports
 *   presentation/    HTTP controllers and WebSocket gateways
 */
@Module({
  imports: [IdentityModule, BookingModule],
  controllers: [],
  providers: [RealtimeGateway],
  exports: [],
})
export class MessagingModule {}
