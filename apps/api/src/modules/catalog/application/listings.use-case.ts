import { Inject, Injectable } from '@nestjs/common';
import { MAX_LISTINGS, type ListingRequest, type ProviderListing, type ServiceType } from '@sernus/contracts';
import { assertCan, subjectOf, type MemberContext, type ProviderPolicy } from '../../../shared/application/access/provider-policy.js';
import { BOOKING_FACTS, type BookingFacts } from '../../../shared/application/access/booking-facts.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { Listing } from '../domain/listing.js';
import { CATEGORY_REPOSITORY, type CategoryRepository } from './ports/catalog.repository.js';
import { LISTING_REPOSITORY, type ListingRepository } from './ports/listing.repository.js';
import { ListingOwners } from './ports/listing-owners.js';

type Member = MemberContext & { policy: ProviderPolicy };

export const listingView = (l: Listing): ProviderListing => ({ ...l.details, id: l.id, status: l.status, updatedAt: l.updatedAt.toISOString() });

const conflict = () => new ConflictError('The service was just changed by someone else; reload and try again');

/** Services are part of the business settings: every member reads them, admins and the Owner change them. */
const assertMay = (member: Member, action: 'read' | 'update') =>
  assertCan(member.policy, action, subjectOf('BusinessSettings', { orgId: member.orgId }));

/** The business can change (not in review or rejected); returns its category id. */
const editableBusiness = async (owners: ListingOwners, orgId: string): Promise<string | null> => {
  const owner = await owners.businessOf(orgId);
  if (!owner) throw new NotFoundError('No such business');
  if (!owner.editable) throw new RuleViolationError('BUSINESS_LOCKED', 'This business can’t change while Sernus reviews it or after a rejection');
  return owner.categoryId;
};

const allowedTypes = async (categories: CategoryRepository, categoryId: string | null): Promise<readonly ServiceType[]> => {
  if (!categoryId) throw new RuleViolationError('LISTING_NEEDS_CATEGORY', 'Pick the business’s category first');
  const category = (await categories.list()).find((c) => c.id === categoryId);
  if (!category) throw new RuleViolationError('LISTING_NEEDS_CATEGORY', 'The business’s category no longer exists');
  return category.rules.serviceTypes;
};

const found = async (listings: ListingRepository, member: Member, id: string) => {
  const listing = await listings.get(member.orgId, id);
  if (!listing) throw new NotFoundError('No such service');
  return listing;
};

@Injectable()
export class ListListingsUseCase {
  constructor(@Inject(LISTING_REPOSITORY) private readonly listings: ListingRepository) {}

  async execute(member: Member): Promise<ProviderListing[]> {
    assertMay(member, 'read');
    return (await this.listings.listForOrg(member.orgId)).map(listingView);
  }
}

@Injectable()
export class CreateListingUseCase {
  constructor(
    @Inject(LISTING_REPOSITORY) private readonly listings: ListingRepository,
    private readonly owners: ListingOwners,
    @Inject(CATEGORY_REPOSITORY) private readonly categories: CategoryRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: Member, input: ListingRequest): Promise<ProviderListing> {
    assertMay(member, 'update');
    const types = await allowedTypes(this.categories, await editableBusiness(this.owners, member.orgId));
    const listing = Listing.create({ id: newId(), orgId: member.orgId, input, allowedTypes: types, now: this.clock.now() });
    if ((await this.listings.create(listing, MAX_LISTINGS)) === 'too_many') {
      throw new RuleViolationError('TOO_MANY_LISTINGS', `At most ${MAX_LISTINGS} services`);
    }
    return listingView(listing);
  }
}

@Injectable()
export class UpdateListingUseCase {
  constructor(
    @Inject(LISTING_REPOSITORY) private readonly listings: ListingRepository,
    private readonly owners: ListingOwners,
    @Inject(CATEGORY_REPOSITORY) private readonly categories: CategoryRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: Member, id: string, input: ListingRequest): Promise<ProviderListing> {
    assertMay(member, 'update');
    const types = await allowedTypes(this.categories, await editableBusiness(this.owners, member.orgId));
    const listing = await found(this.listings, member, id);
    listing.update(input, types, this.clock.now());
    if (!(await this.listings.save(listing))) throw conflict();
    return listingView(listing);
  }
}

abstract class ChangeStatus {
  constructor(
    private readonly listings: ListingRepository,
    private readonly owners: ListingOwners,
    private readonly clock: Clock,
  ) {}

  protected abstract apply(listing: Listing, now: Date): void;
  /** Refuses the change for reasons outside the listing (bookings); nothing by default. */
  protected async check(_listing: Listing): Promise<void> {}

  async execute(member: Member, id: string): Promise<ProviderListing> {
    assertMay(member, 'update');
    await editableBusiness(this.owners, member.orgId);
    const listing = await found(this.listings, member, id);
    await this.check(listing);
    this.apply(listing, this.clock.now());
    if (!(await this.listings.save(listing))) throw conflict();
    return listingView(listing);
  }
}

/**
 * Hidden from profile and search; confirmed bookings go ahead. Refused while bookings for it still
 * wait for the provider's answer (422 SERVICE_HAS_PENDING, `details.bookingIds`): answer them first.
 */
@Injectable()
export class PauseListingUseCase extends ChangeStatus {
  constructor(
    @Inject(LISTING_REPOSITORY) listings: ListingRepository,
    owners: ListingOwners,
    @Inject(BOOKING_FACTS) private readonly bookings: BookingFacts,
    @Inject(CLOCK) clock: Clock,
  ) {
    super(listings, owners, clock);
  }

  protected override async check(listing: Listing) {
    const bookingIds = await this.bookings.awaitingAnswer(listing.id);
    if (bookingIds.length > 0) {
      throw new RuleViolationError('SERVICE_HAS_PENDING', 'Confirm or decline this service’s waiting bookings before pausing it', { bookingIds });
    }
  }

  protected apply(listing: Listing, now: Date) {
    listing.pause(now);
  }
}

@Injectable()
export class ResumeListingUseCase extends ChangeStatus {
  constructor(@Inject(LISTING_REPOSITORY) listings: ListingRepository, owners: ListingOwners, @Inject(CLOCK) clock: Clock) {
    super(listings, owners, clock);
  }

  protected apply(listing: Listing, now: Date) {
    listing.resume(now);
  }
}

/**
 * OB-04: a business always keeps at least one service. A service with bookings not finished yet
 * can't be deleted (422 SERVICE_IN_USE; the app offers pause, which lets them go ahead).
 */
@Injectable()
export class DeleteListingUseCase {
  constructor(
    @Inject(LISTING_REPOSITORY) private readonly listings: ListingRepository,
    private readonly owners: ListingOwners,
    @Inject(BOOKING_FACTS) private readonly bookings: BookingFacts,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: Member, id: string): Promise<void> {
    assertMay(member, 'update');
    await editableBusiness(this.owners, member.orgId);
    const listing = await found(this.listings, member, id);
    if (await this.bookings.serviceInUse(listing.id)) {
      throw new RuleViolationError('SERVICE_IN_USE', 'This service has bookings that aren’t finished; pause it instead');
    }
    listing.remove(this.clock.now());
    const result = await this.listings.remove(listing);
    if (result === 'last') throw new RuleViolationError('LAST_LISTING', 'Add another service before removing this one');
    if (result === 'conflict') throw conflict();
  }
}
