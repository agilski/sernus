import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { MediaService } from '../../media/application/media.service.js';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import { PROVIDER_MEDIA_SUBJECT } from '../application/ports/provider-media.port.js';

/**
 * Who opens a business's photos and QRIS image through /media/:id: its team and Sernus admin.
 * Customers and guests get a live business's photos as links inside the public profile and cards
 * (MediaService.publicPhotos, `provider_photo` only). The KTP never follows this rule: the media
 * module opens it for Sernus admin only.
 */
@Injectable()
export class ProviderMediaRule implements OnModuleInit {
  constructor(
    private readonly media: MediaService,
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
  ) {}

  onModuleInit() {
    this.media.rules.allow(PROVIDER_MEDIA_SUBJECT, async (viewer, orgId) => {
      if (viewer.kind === 'admin') return true;
      if (viewer.kind !== 'staff') return false;
      return (await this.memberships.findActive(viewer.userId))?.orgId === orgId;
    });
  }
}
