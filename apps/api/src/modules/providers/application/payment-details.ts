import { Inject, Injectable } from '@nestjs/common';
import type { Bank } from '@sernus/contracts';
import { PROVIDER_MEDIA, type ProviderMedia } from './ports/provider-media.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';

/**
 * Where a business is paid (billing's payment screen, 9.2): its main bank account and a link to its
 * QRIS image, which only the booking's customer gets this way (the image never has a public link).
 */
@Injectable()
export class ProviderPaymentDetails {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
  ) {}

  async detailsOf(orgId: string): Promise<{
    bank: { bank: Bank; accountNumber: string; accountHolder: string } | null;
    qris: { url: string; urlExpiresAt: string | null } | null;
  }> {
    // Only what Sernus approved: a method a live business added waits for its re-review (13.3).
    const methods = ((await this.orgs.get(orgId))?.paymentMethods ?? []).filter((m) => m.review === 'approved');
    const main = methods.find((m) => m.kind === 'bank' && m.isMain);
    const qris = methods.find((m) => m.kind === 'qris');
    return {
      bank: main?.kind === 'bank' ? { bank: main.bank, accountNumber: main.accountNumber, accountHolder: main.accountHolder } : null,
      qris: qris?.kind === 'qris' ? await this.media.qrisLink(orgId, qris.mediaId) : null,
    };
  }
}
