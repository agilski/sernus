import { Inject, Injectable } from '@nestjs/common';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';

/** Businesses' names and time zones for booking's lists (exported by ProvidersModule): any status, so old bookings still show who. */
@Injectable()
export class ProviderDirectory {
  constructor(@Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository) {}

  async summariesOf(orgIds: readonly string[]): Promise<Map<string, { name: string | null; timeZone: string }>> {
    const found = await Promise.all([...new Set(orgIds)].map((id) => this.orgs.get(id)));
    return new Map(found.flatMap((org) => (org ? [[org.id, { name: org.name, timeZone: org.timeZone }] as const] : [])));
  }

  /** The business's category id (its rules: work evidence photos, 8.2); null when unknown or not chosen. */
  async categoryOf(orgId: string): Promise<string | null> {
    return (await this.orgs.get(orgId))?.categoryId ?? null;
  }

  /** Whether the business is live (chat's Ask a question, roadmap 7.2). */
  async isLive(orgId: string): Promise<boolean> {
    return (await this.orgs.get(orgId))?.isPublic ?? false;
  }
}
