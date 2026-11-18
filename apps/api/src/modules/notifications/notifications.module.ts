import { Module } from '@nestjs/common';

/**
 * Notifications bounded context.
 * Owns: In-app notification list, push delivery, channel preferences.
 * Publishes: none (listens only).
 * Postgres schema: notifications.* (no other module reads these tables).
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
export class NotificationsModule {}
