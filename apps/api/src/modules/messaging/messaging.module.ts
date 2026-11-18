import { Module } from '@nestjs/common';

/**
 * Messaging bounded context.
 * Owns: One conversation per booking, messages, attachments, read state.
 * Publishes: MessageSent.
 * Postgres schema: messaging.* (no other module reads these tables).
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
export class MessagingModule {}
