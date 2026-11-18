import { Module } from '@nestjs/common';

/**
 * Identity bounded context.
 * Owns: Users, sessions, email OTP login, user_identities, push tokens.
 * Publishes: UserRegistered.
 * Postgres schema: identity.* (no other module reads these tables).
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
export class IdentityModule {}
