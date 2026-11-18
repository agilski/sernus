import { Module } from '@nestjs/common';

/**
 * Media bounded context.
 * Owns: Uploads through presigned URLs, image processing.
 * Publishes: MediaUploaded.
 * Postgres schema: media.* (no other module reads these tables).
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
export class MediaModule {}
