import { Inject, Injectable } from '@nestjs/common';
import type { AddBankAccountRequest, ProviderPaymentMethod, SetQrisRequest } from '@sernus/contracts';
import { newId } from '../../../shared/domain/id.js';
import { loadFor, paymentMethodsView, saveOrConflict, type Member } from './business-editing.js';
import { PROVIDER_MEDIA, type ProviderMedia } from './ports/provider-media.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';

/** Setup step 4 and Settings → Payment methods: every member sees them, only the Owner changes them. */
@Injectable()
export class ListPaymentMethodsUseCase {
  constructor(@Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository) {}

  async execute(member: Member): Promise<ProviderPaymentMethod[]> {
    return paymentMethodsView(await loadFor(this.orgs, member, 'read', 'PaymentMethods'));
  }
}

@Injectable()
export class AddBankAccountUseCase {
  constructor(@Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository) {}

  async execute(member: Member, input: AddBankAccountRequest): Promise<ProviderPaymentMethod[]> {
    const org = await loadFor(this.orgs, member, 'update', 'PaymentMethods');
    org.addBankAccount(newId(), input);
    await saveOrConflict(this.orgs, org);
    return paymentMethodsView(org);
  }
}

/** One QRIS per business: the image is attached first; a replaced one is deleted after saving. */
@Injectable()
export class SetQrisUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
  ) {}

  async execute(member: Member, input: SetQrisRequest): Promise<ProviderPaymentMethod[]> {
    const org = await loadFor(this.orgs, member, 'update', 'PaymentMethods');
    const replaced = org.setQris(newId(), input.mediaId);
    await this.media.attach(input.mediaId, { by: member.userId, orgId: org.id, purposes: ['qris_code'] });
    await saveOrConflict(this.orgs, org);
    if (replaced) await this.media.remove([replaced]);
    return paymentMethodsView(org);
  }
}

@Injectable()
export class MakeMainAccountUseCase {
  constructor(@Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository) {}

  async execute(member: Member, id: string): Promise<ProviderPaymentMethod[]> {
    const org = await loadFor(this.orgs, member, 'update', 'PaymentMethods');
    org.makeMainAccount(id);
    await saveOrConflict(this.orgs, org);
    return paymentMethodsView(org);
  }
}

@Injectable()
export class RemovePaymentMethodUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
  ) {}

  async execute(member: Member, id: string): Promise<ProviderPaymentMethod[]> {
    const org = await loadFor(this.orgs, member, 'update', 'PaymentMethods');
    const qrisImage = org.removePaymentMethod(id);
    await saveOrConflict(this.orgs, org);
    if (qrisImage) await this.media.remove([qrisImage]);
    return paymentMethodsView(org);
  }
}
