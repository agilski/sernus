import { Inject, Injectable } from '@nestjs/common';
import type { OwnerIdView, SetOwnerIdRequest } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import type { ProviderOrg } from '../domain/provider-org.js';
import { loadFor, saveOrConflict, type Member } from './business-editing.js';
import { PROVIDER_MEDIA, type ProviderMedia } from './ports/provider-media.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';

/** Only whether it is there: the photo itself opens for Sernus admin only (media module). */
const view = (org: ProviderOrg): OwnerIdView => ({
  uploaded: org.ownerId !== null,
  uploadedAt: org.ownerId?.uploadedAt.toISOString() ?? null,
});

/** Setup step 5: the Owner's KTP. */
@Injectable()
export class GetOwnerIdUseCase {
  constructor(@Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository) {}

  async execute(member: Member): Promise<OwnerIdView> {
    return view(await loadFor(this.orgs, member, 'read', 'OwnerId'));
  }
}

@Injectable()
export class SetOwnerIdUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: Member, input: SetOwnerIdRequest): Promise<OwnerIdView> {
    const org = await loadFor(this.orgs, member, 'update', 'OwnerId');
    const replaced = org.setOwnerId(input.mediaId, this.clock.now());
    await this.media.attach(input.mediaId, { by: member.userId, orgId: org.id, purposes: ['ktp'] });
    await saveOrConflict(this.orgs, org);
    if (replaced) await this.media.remove([replaced]);
    return view(org);
  }
}
