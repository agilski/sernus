import { Inject, Injectable } from '@nestjs/common';
import type {
  AddClosedDateRequest,
  BusinessBasicsRequest,
  LocationRequest,
  OnlineLinksRequest,
  PhotosRequest,
  ProviderProfile,
  WorkingHoursRequest,
} from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import type { ProviderOrg } from '../domain/provider-org.js';
import { loadFor, localDate, profileView, saveOrConflict, type Member } from './business-editing.js';
import { CATALOG, type CatalogPort } from './ports/catalog.port.js';
import { CLOSED_DATES_REPOSITORY, type ClosedDatesRepository } from './ports/closed-dates.repository.js';
import { PROVIDER_MEDIA, type ProviderMedia } from './ports/provider-media.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';

/** Everything the setup steps edit, for every member (operators see the profile, view only). */
@Injectable()
export class GetProfileUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(CLOSED_DATES_REPOSITORY) private readonly closedDates: ClosedDatesRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: Member): Promise<ProviderProfile> {
    return this.viewOf(await loadFor(this.orgs, member, 'read', 'BusinessSettings'));
  }

  /** The profile with closed dates from today on, in the business's time zone. */
  async viewOf(org: ProviderOrg): Promise<ProviderProfile> {
    return profileView(org, await this.closedDates.list(org.id, localDate(this.clock.now(), org.timeZone)));
  }
}

/** Setup steps 1, 2, 7 and 8 (and the same edits in Settings later): admins and the Owner. */
abstract class EditSettings<Input> {
  constructor(
    protected readonly orgs: ProviderOrgRepository,
    protected readonly profile: GetProfileUseCase,
  ) {}

  protected abstract apply(org: ProviderOrg, input: Input): Promise<void> | void;

  async execute(member: Member, input: Input): Promise<ProviderProfile> {
    const org = await loadFor(this.orgs, member, 'update', 'BusinessSettings');
    await this.apply(org, input);
    await saveOrConflict(this.orgs, org);
    return this.profile.viewOf(org);
  }
}

@Injectable()
export class UpdateBasicsUseCase extends EditSettings<BusinessBasicsRequest> {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository,
    profile: GetProfileUseCase,
    @Inject(CATALOG) private readonly catalog: CatalogPort,
  ) {
    super(orgs, profile);
  }

  protected async apply(org: ProviderOrg, input: BusinessBasicsRequest) {
    org.assertEditable();
    const category = await this.catalog.category(input.categoryId);
    if (!category) throw new RuleViolationError('CATEGORY_UNKNOWN', 'No such category');
    org.updateBasics({ ...input, category });
  }
}

@Injectable()
export class SetLocationUseCase extends EditSettings<LocationRequest> {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository,
    profile: GetProfileUseCase,
    @Inject(CATALOG) private readonly catalog: CatalogPort,
  ) {
    super(orgs, profile);
  }

  protected async apply(org: ProviderOrg, input: LocationRequest) {
    org.assertEditable();
    // An area Sernus hid stays with businesses already serving it (13.3); only new picks must be live.
    const unavailable = (await this.catalog.unavailableAreas(input.areaIds)).filter((id) => !org.areaIds.includes(id));
    if (unavailable.length > 0) {
      throw new RuleViolationError('AREA_NOT_AVAILABLE', 'Only live areas can be served', { areaIds: unavailable });
    }
    org.setLocation(input);
  }
}

/** Step 6. New files are attached before saving (only their uploader can); files left out are deleted after. */
@Injectable()
export class SetPhotosUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    private readonly profile: GetProfileUseCase,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
  ) {}

  async execute(member: Member, input: PhotosRequest): Promise<ProviderProfile> {
    const org = await loadFor(this.orgs, member, 'update', 'BusinessSettings');
    const { added, removed } = org.setPhotos(input);
    for (const mediaId of added) await this.media.attach(mediaId, { by: member.userId, orgId: org.id, purposes: ['provider_photo'] });
    await saveOrConflict(this.orgs, org);
    await this.media.remove(removed);
    return this.profile.viewOf(org);
  }
}

@Injectable()
export class SetWorkingHoursUseCase extends EditSettings<WorkingHoursRequest> {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository,
    profile: GetProfileUseCase,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    super(orgs, profile);
  }

  protected apply(org: ProviderOrg, input: WorkingHoursRequest) {
    org.setWorkingHours(input.days, this.clock.now());
  }
}

@Injectable()
export class SetLinksUseCase extends EditSettings<OnlineLinksRequest> {
  constructor(@Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository, profile: GetProfileUseCase) {
    super(orgs, profile);
  }

  protected apply(org: ProviderOrg, input: OnlineLinksRequest) {
    org.setLinks(input);
  }
}

/** How far ahead a closed date can be set. */
const CLOSED_DATE_MAX_DAYS = 365;

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

@Injectable()
export class AddClosedDateUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(CLOSED_DATES_REPOSITORY) private readonly closedDates: ClosedDatesRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: Member, input: AddClosedDateRequest): Promise<void> {
    const org = await loadFor(this.orgs, member, 'update', 'BusinessSettings');
    org.assertEditable();
    const today = localDate(this.clock.now(), org.timeZone);
    if (input.date < today) throw new RuleViolationError('CLOSED_DATE_IN_PAST', 'That date has passed');
    if (input.date > addDays(today, CLOSED_DATE_MAX_DAYS)) {
      throw new RuleViolationError('CLOSED_DATE_TOO_FAR', `At most ${CLOSED_DATE_MAX_DAYS} days ahead`);
    }
    await this.closedDates.put(org.id, input);
  }
}

@Injectable()
export class RemoveClosedDateUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(CLOSED_DATES_REPOSITORY) private readonly closedDates: ClosedDatesRepository,
  ) {}

  async execute(member: Member, date: string): Promise<void> {
    const org = await loadFor(this.orgs, member, 'update', 'BusinessSettings');
    org.assertEditable();
    await this.closedDates.remove(org.id, date);
  }
}
