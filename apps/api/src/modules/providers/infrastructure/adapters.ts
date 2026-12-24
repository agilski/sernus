import { Injectable, Logger } from '@nestjs/common';
import type { MediaPurpose } from '@sernus/contracts';
import { CatalogLookup } from '../../catalog/application/catalog-lookup.js';
import { WarrantiesUseCase } from '../../catalog/application/warranties.js';
import { AccountDirectory } from '../../identity/application/account-directory.js';
import { CustomerDirectory } from '../../identity/application/customer-directory.js';
import { MediaService } from '../../media/application/media.service.js';
import type { AccountNames } from '../application/ports/account-names.port.js';
import type { CatalogPort } from '../application/ports/catalog.port.js';
import type { Customers } from '../application/ports/customers.port.js';
import { PROVIDER_MEDIA_SUBJECT, type ProviderMedia } from '../application/ports/provider-media.port.js';

/** The catalog module's exported lookup, behind setup's port. */
@Injectable()
export class CatalogAdapter implements CatalogPort {
  constructor(
    private readonly lookup: CatalogLookup,
    private readonly warranties: WarrantiesUseCase,
  ) {}

  publicWarrantiesOf(orgId: string) {
    return this.warranties.publicOf(orgId);
  }

  category(id: string) {
    return this.lookup.category(id);
  }

  unavailableAreas(ids: readonly string[]) {
    return this.lookup.unavailableAreas(ids);
  }

  hiddenAreas(ids: readonly string[]) {
    return this.lookup.hiddenAreas(ids);
  }

  hasListings(orgId: string) {
    return this.lookup.hasListings(orgId);
  }

  listings(orgId: string) {
    return this.lookup.listingsOf(orgId);
  }

  areaAt(lat: number, lng: number) {
    return this.lookup.areaAt(lat, lng);
  }

  publicListingsOf(orgIds: readonly string[]) {
    return this.lookup.publicListingsOf(orgIds);
  }

  servicesMatching(text: string, limit: number) {
    return this.lookup.servicesMatching(text, limit);
  }

  categoriesMatching(text: string) {
    return this.lookup.categoriesMatching(text);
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

  /** Only `provider_photo` files: a QRIS image or KTP attached to the business never gets a public link. */
  publicPhotos(orgId: string, mediaIds: readonly string[]) {
    return this.media.publicPhotos({ type: PROVIDER_MEDIA_SUBJECT, id: orgId }, mediaIds, ['provider_photo']);
  }

  /** The `qris_code` file only, attached to this business. */
  async qrisLink(orgId: string, mediaId: string) {
    const { photos, expiresAt } = await this.media.publicPhotos({ type: PROVIDER_MEDIA_SUBJECT, id: orgId }, [mediaId], ['qris_code']);
    const photo = photos.get(mediaId);
    return photo ? { url: photo.url, urlExpiresAt: expiresAt } : null;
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

/** Identity's exported customer directory (saved addresses, saved providers), behind discovery's port. */
@Injectable()
export class CustomersAdapter implements Customers {
  constructor(private readonly directory: CustomerDirectory) {}

  addressOf(userId: string, addressId: string) {
    return this.directory.addressOf(userId, addressId);
  }

  saveProvider(userId: string, orgId: string) {
    return this.directory.saveProvider(userId, orgId);
  }

  unsaveProvider(userId: string, orgId: string) {
    return this.directory.unsaveProvider(userId, orgId);
  }

  savedProviders(userId: string) {
    return this.directory.savedProviders(userId);
  }

  savedAmong(userId: string, orgIds: readonly string[]) {
    return this.directory.savedAmong(userId, orgIds);
  }
}
