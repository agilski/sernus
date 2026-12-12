import { Inject, Logger, Module, type OnApplicationBootstrap, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.js';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { HousekeepingTasks } from '../../shared/infrastructure/housekeeping/housekeeping-tasks.js';
import { OutboxHandlers } from '../../shared/infrastructure/outbox/outbox-handlers.js';
import { CleanUpMediaUseCase } from './application/clean-up-media.use-case.js';
import { ConfirmUploadUseCase } from './application/confirm-upload.use-case.js';
import { GetMediaUseCase } from './application/get-media.use-case.js';
import { MediaAccessRules } from './application/media-access-rules.js';
import { MediaViews } from './application/media-views.js';
import { MediaService } from './application/media.service.js';
import { IMAGE_CLEANER } from './application/ports/image-cleaner.port.js';
import { MEDIA_REPOSITORY } from './application/ports/media.repository.js';
import { STORAGE, type StoragePort } from './application/ports/storage.port.js';
import { ProcessPhotoUseCase } from './application/process-photo.use-case.js';
import { RequestUploadUseCase } from './application/request-upload.use-case.js';
import type { MediaUploaded } from './domain/media-file.js';
import { PrismaMediaRepository } from './infrastructure/prisma-media.repository.js';
import { S3Storage, UnconfiguredStorage } from './infrastructure/s3-storage.js';
import { SharpImageCleaner } from './infrastructure/sharp-image-cleaner.js';
import { MediaController } from './presentation/media.controller.js';

const HOUR = 60 * 60 * 1000;
/** Longer than the clean-up's 1 hour and 7 days, so the rule only catches what the clean-up missed. */
const UPLOADS_EXPIRE_DAYS = 7;

const createStorage = (config: ConfigService<Env, true>): StoragePort => {
  const endpoint = config.get('S3_ENDPOINT', { infer: true });
  const bucket = config.get('S3_BUCKET', { infer: true });
  const accessKeyId = config.get('S3_ACCESS_KEY_ID', { infer: true });
  const secretAccessKey = config.get('S3_SECRET_ACCESS_KEY', { infer: true });
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return new UnconfiguredStorage();
  return new S3Storage({
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    region: config.get('S3_REGION', { infer: true }),
    forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
  });
};

/**
 * Media bounded context.
 * Owns: uploaded files (purpose, owner, status, the subject they're attached to) and their objects
 *   in the private bucket: presigned uploads and downloads, the confirm check (exact size, real
 *   file type), photo cleaning in the worker (metadata removed, 2048 px WebP + 400 px thumbnail),
 *   the hourly clean-up of abandoned and unused files.
 * Publishes: MediaUploaded (outbox).
 * Reacts to: its own MediaUploaded for photos (worker, `media.process-photo`).
 * Provides: MediaService (attach a file to a subject, remove it, links to public photos) and MediaAccessRules (who may see
 *   a subject's files), for the modules that use files.
 * Postgres schema: media.* (no other module reads these tables).
 */
@Module({
  controllers: [MediaController],
  providers: [
    RequestUploadUseCase,
    ConfirmUploadUseCase,
    GetMediaUseCase,
    ProcessPhotoUseCase,
    CleanUpMediaUseCase,
    MediaViews,
    MediaAccessRules,
    MediaService,
    { provide: CLOCK, useValue: systemClock },
    { provide: MEDIA_REPOSITORY, useClass: PrismaMediaRepository },
    { provide: STORAGE, inject: [ConfigService], useFactory: createStorage },
    { provide: IMAGE_CLEANER, useClass: SharpImageCleaner },
  ],
  exports: [MediaService],
})
export class MediaModule implements OnModuleInit, OnApplicationBootstrap {
  readonly #logger = new Logger(MediaModule.name);

  constructor(
    private readonly handlers: OutboxHandlers,
    private readonly tasks: HousekeepingTasks,
    private readonly processPhoto: ProcessPhotoUseCase,
    private readonly cleanUp: CleanUpMediaUseCase,
    private readonly config: ConfigService<Env, true>,
    @Inject(STORAGE) private readonly storage: StoragePort,
  ) {}

  onModuleInit(): void {
    this.handlers.on<MediaUploaded['payload']>('MediaUploaded', 'media.process-photo', async ({ payload }) => {
      if (payload.contentType !== 'application/pdf') await this.processPhoto.execute(payload.mediaId);
    });
    this.tasks.every('media.clean-up', HOUR, () => this.cleanUp.execute());
  }

  /**
   * Development and tests: a fresh MinIO has no bucket yet (staging and production buckets come from
   * Railway). Everywhere: the bucket expires leftovers in `uploads/` (see S3Storage.expireUploads);
   * a store that refuses it only loses the safety net, so that is a warning, not a failed start.
   */
  async onApplicationBootstrap(): Promise<void> {
    if (!(this.storage instanceof S3Storage)) return;
    if (this.config.get('NODE_ENV', { infer: true }) !== 'production') await this.storage.ensureBucket();
    try {
      await this.storage.expireUploads(UPLOADS_EXPIRE_DAYS);
    } catch (err) {
      this.#logger.warn({ event: 'media.uploads_expiry_not_set', err }, 'The bucket refused the uploads/ expiry rule; the hourly clean-up still runs');
    }
  }
}
