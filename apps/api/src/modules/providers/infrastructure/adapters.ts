import { Injectable, Logger } from '@nestjs/common';
import type { MediaPurpose } from '@sernus/contracts';
import { CatalogLookup } from '../../catalog/application/catalog-lookup.js';
import { AccountDirectory } from '../../identity/application/account-directory.js';
import { MediaService } from '../../media/application/media.service.js';
import type { AccountNames } from '../application/ports/account-names.port.js';
import type { CatalogPort } from '../application/ports/catalog.port.js';
import { PROVIDER_MEDIA_SUBJECT, type ProviderMedia } from '../application/ports/provider-media.port.js';

/** The catalog module's exported lookup, behind setup's port. */
@Injectable()
export class CatalogAdapter implements CatalogPort {
  constructor(private readonly lookup: CatalogLookup) {}

  category(id: string) {
    return this.lookup.category(id);
  }

  unavailableAreas(ids: readonly string[]) {
    return this.lookup.unavailableAreas(ids);
  }

  hasListings(orgId: string) {
    return this.lookup.hasListings(orgId);
  }

  listings(orgId: string) {
    return this.lookup.listingsOf(orgId);
  }
}

/** The media module's exported service, behind setup's port. */
@Injectable()
export class MediaAdapter implements ProviderMedia {
  private readonly logger = new Logger(MediaAdapter.name);

  constructor(private readonly media: MediaService) {}

  attach(mediaId: string, input: { by: string; orgId: string; purposes: readonly MediaPurpose[] }) {
    return this.media.attach(mediaId, { by: input.by, purposes: input.purposes, subject: { type: PROVIDER_MEDIA_SUBJECT, id: input.orgId } });
  }

  /** After the business was saved: a file that fails to delete is logged, not an error for the caller. */
  async remove(mediaIds: readonly string[]) {
    for (const mediaId of mediaIds) {
      try {
        await this.media.remove(mediaId);
      } catch (err) {
        this.logger.warn({ event: 'provider.media_remove_failed', mediaId, err }, 'Could not delete a replaced file');
      }
    }
  }

  deleteNow(mediaId: string) {
    return this.media.remove(mediaId);
  }
}

/** Identity's exported account directory, behind the team's port. */
@Injectable()
export class AccountNamesAdapter implements AccountNames {
  constructor(private readonly directory: AccountDirectory) {}

  namesOf(userIds: readonly string[]) {
    return this.directory.namesOf(userIds);
  }
}
