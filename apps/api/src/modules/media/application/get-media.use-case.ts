import { Inject, Injectable } from '@nestjs/common';
import type { MediaView } from '@sernus/contracts';
import { ADMIN_AUDIT_LOG, type AdminAuditLog } from '../../../shared/application/admin-audit.port.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { NotFoundError } from '../../../shared/domain/errors.js';
import { MediaAccessRules } from './media-access-rules.js';
import { MediaViews } from './media-views.js';
import { MEDIA_REPOSITORY, type MediaRepository } from './ports/media.repository.js';

/**
 * A file for one viewer. A KTP opens only for Sernus admin (recorded in the admin log); its uploader
 * sees its status without a URL. Any other file opens for its uploader, and for whoever the rule of
 * the subject it is attached to allows. Everyone else gets "not found", so ids reveal nothing.
 */
@Injectable()
export class GetMediaUseCase {
  constructor(
    @Inject(MEDIA_REPOSITORY) private readonly media: MediaRepository,
    private readonly views: MediaViews,
    private readonly rules: MediaAccessRules,
    @Inject(ADMIN_AUDIT_LOG) private readonly audit: AdminAuditLog,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(viewer: AuthUser, mediaId: string): Promise<MediaView> {
    const media = await this.media.get(mediaId);
    if (!media) throw notFound();
    const isUploader = media.ownerId === viewer.userId;

    if (media.purpose === 'ktp') {
      if (viewer.kind === 'admin' && media.status === 'ready') {
        await this.audit.record({ adminId: viewer.userId, action: 'media.ktp_viewed', targetType: 'media', targetId: media.id, at: this.clock.now() });
        return this.views.of(media, true);
      }
      if (isUploader) return this.views.of(media, false);
      throw notFound();
    }

    if (isUploader || (media.subject && (await this.rules.allows(viewer, media.subject)))) return this.views.of(media, true);
    throw notFound();
  }
}

const notFound = () => new NotFoundError('No such file');
