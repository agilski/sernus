import { Inject, Injectable } from '@nestjs/common';
import { CATALOG, type CatalogPort } from './ports/catalog.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';

/**
 * What booking may ask about a business before Book Now (exported by ProvidersModule): null unless
 * it is live (not draft, in review, rejected or suspended); whether its bookings are paused for an
 * unpaid admin fee statement (13.2); whether it serves the city a map point
 * is in (by boundary, as the profile's `servesAddress`; a point in no known city isn't served); its
 * category (a quote request's brief questions) and time zone (a quote request's dates).
 */
@Injectable()
export class ProviderBookingGate {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(CATALOG) private readonly catalog: CatalogPort,
  ) {}

  async forBooking(orgId: string, point: { lat: number; lng: number }): Promise<{ servesPoint: boolean; categoryId: string | null; timeZone: string; acceptingBookings: boolean } | null> {
    const org = await this.orgs.get(orgId);
    if (!org?.isPublic) return null;
    const area = await this.catalog.areaAt(point.lat, point.lng);
    return { servesPoint: area !== null && org.areaIds.includes(area), categoryId: org.categoryId, timeZone: org.timeZone, acceptingBookings: org.acceptsBookings };
  }
}
