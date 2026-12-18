import { Inject, Injectable } from '@nestjs/common';
import { MAX_WARRANTIES, type EditWarrantyRequest, type ProviderWarranty, type PublicWarranty, type WarrantyLength, type WarrantyRequest } from '@sernus/contracts';
import { assertCan, subjectOf, type MemberContext, type ProviderPolicy } from '../../../shared/application/access/provider-policy.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import type { Listing } from '../domain/listing.js';
import { Warranty } from '../domain/warranty.js';
import { LISTING_REPOSITORY, type ListingRepository } from './ports/listing.repository.js';
import { ListingOwners } from './ports/listing-owners.js';
import { WARRANTY_REPOSITORY, type WarrantyRepository } from './ports/warranty.repository.js';

type Member = MemberContext & { policy: ProviderPolicy };

/** What a sent invoice keeps of a warranty (billing adds the service and the end date). */
export interface WarrantyTerms {
  title: string;
  covered: string;
  length: WarrantyLength;
}

/** Warranties are business settings, like services: every member reads them, the Owner and Admins change them. */
const assertMay = (member: Member, action: 'read' | 'update') =>
  assertCan(member.policy, action, subjectOf('BusinessSettings', { orgId: member.orgId }));

const notFound = () => new NotFoundError('No such warranty');

/**
 * Settings → Warranty (11.2): the business's warranties, at most 20, each covering some of its own
 * services. Customers see them on the profile (active services only) and on sent invoices, which
 * keep their own copy (`forService`, read by billing when the invoice is sent).
 */
@Injectable()
export class WarrantiesUseCase {
  constructor(
    @Inject(WARRANTY_REPOSITORY) private readonly warranties: WarrantyRepository,
    @Inject(LISTING_REPOSITORY) private readonly listings: ListingRepository,
    private readonly owners: ListingOwners,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(member: Member): Promise<ProviderWarranty[]> {
    assertMay(member, 'read');
    const [warranties, services] = await Promise.all([this.warranties.listForOrg(member.orgId), this.servicesOf(member.orgId)]);
    return warranties.map((w) => teamView(w, services));
  }

  async create(member: Member, body: WarrantyRequest): Promise<ProviderWarranty> {
    assertMay(member, 'update');
    await this.editable(member.orgId);
    const services = await this.servicesOf(member.orgId);
    const warranty = Warranty.create({ id: newId(), orgId: member.orgId, input: body, ownServiceIds: new Set(services.keys()), now: this.clock.now() });
    if ((await this.warranties.create(warranty, MAX_WARRANTIES)) === 'too_many') {
      throw new RuleViolationError('TOO_MANY_WARRANTIES', `At most ${MAX_WARRANTIES} warranties`);
    }
    return teamView(warranty, services);
  }

  async edit(member: Member, id: string, body: EditWarrantyRequest): Promise<ProviderWarranty> {
    assertMay(member, 'update');
    await this.editable(member.orgId);
    const [warranty, services] = await Promise.all([this.warranties.get(member.orgId, id), this.servicesOf(member.orgId)]);
    if (!warranty) throw notFound();
    const { version, ...input } = body;
    const changed = warranty.edit({ input, seenVersion: version, ownServiceIds: new Set(services.keys()), now: this.clock.now() });
    if (changed && !(await this.warranties.save(warranty, version))) throw new ConflictError('This warranty was just changed; reload and try again');
    return teamView(warranty, services);
  }

  /** Sent invoices keep their copy. */
  async remove(member: Member, id: string): Promise<void> {
    assertMay(member, 'update');
    await this.editable(member.orgId);
    if (!(await this.warranties.remove(member.orgId, id))) throw notFound();
  }

  /** C02 profile: each warranty with the active services it covers; one covering none is left out. */
  async publicOf(orgId: string): Promise<PublicWarranty[]> {
    const [warranties, services] = await Promise.all([this.warranties.listForOrg(orgId), this.servicesOf(orgId)]);
    const active = new Map([...services].filter(([, l]) => l.status === 'active'));
    return warranties
      .map((w) => {
        const { id, title, covered, length } = w.snapshot();
        return { id, title, covered, length, services: refs(w, active) };
      })
      .filter((w) => w.services.length > 0);
  }

  /** The business's warranties covering this service, oldest first (whatever the service's state now). */
  async forService(orgId: string, listingId: string): Promise<WarrantyTerms[]> {
    return (await this.warranties.listForOrg(orgId))
      .map((w) => w.snapshot())
      .filter((w) => w.serviceIds.includes(listingId))
      .map(({ title, covered, length }) => ({ title, covered, length }));
  }

  /** The business's services that still exist (paused ones too), by id. */
  private async servicesOf(orgId: string): Promise<Map<string, Listing>> {
    return new Map((await this.listings.listForOrg(orgId)).map((l) => [l.id, l]));
  }

  private async editable(orgId: string): Promise<void> {
    const owner = await this.owners.businessOf(orgId);
    if (!owner) throw new NotFoundError('No such business');
    if (!owner.editable) throw new RuleViolationError('BUSINESS_LOCKED', 'This business can’t change while Sernus reviews it or after a rejection');
  }
}

const refs = (w: Warranty, services: ReadonlyMap<string, Listing>) =>
  w
    .snapshot()
    .serviceIds.map((id) => services.get(id))
    .filter((l): l is Listing => l !== undefined)
    .map((l) => ({ id: l.id, title: l.details.title }));

const teamView = (w: Warranty, services: ReadonlyMap<string, Listing>): ProviderWarranty => {
  const { id, title, covered, length, version, updatedAt } = w.snapshot();
  return { id, title, covered, length, services: refs(w, services), version, updatedAt: updatedAt.toISOString() };
};
