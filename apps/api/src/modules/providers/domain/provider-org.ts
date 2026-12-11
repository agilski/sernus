import {
  MAX_BANK_ACCOUNTS,
  OTHER_CATEGORY,
  type Bank,
  type OpenDay,
  type ProviderMemberRole,
  type ProviderOrgStatus,
  type SetupStepKey,
} from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';

export interface Link {
  value: string;
  on: boolean;
}

export interface Links {
  website: Link | null;
  instagram: Link | null;
  facebook: Link | null;
  googleMaps: Link | null;
}

export interface Photos {
  coverMediaId: string | null;
  profileMediaId: string | null;
  /** In display order: the first 3 show on the profile. */
  galleryMediaIds: string[];
}

export type PaymentMethod =
  | { id: string; kind: 'bank'; bank: Bank; accountNumber: string; accountHolder: string; isMain: boolean }
  | { id: string; kind: 'qris'; mediaId: string };

export interface ProviderOrgProps {
  id: string;
  /** Set in setup step 1. */
  name: string | null;
  details: string | null;
  yearsExperience: number | null;
  status: ProviderOrgStatus;
  /** Catalog category id (no relation across schemas); one per provider, locked once approved. */
  categoryId: string | null;
  /** What the provider typed under Other, for Sernus to check. */
  suggestedCategory: string | null;
  location: { address: string; lat: number; lng: number } | null;
  /** Live catalog areas (cities) served. */
  areaIds: string[];
  photos: Photos;
  workingHours: OpenDay[];
  /** When the Owner or an Admin saved the hours (the pre-set ones count once saved). */
  workingHoursSavedAt: Date | null;
  links: Links;
  paymentMethods: PaymentMethod[];
  /** The Owner's KTP (seen only by Sernus). */
  ownerId: { mediaId: string; uploadedAt: Date } | null;
  /** IANA zone the hours and closed dates are in. */
  timeZone: string;
  createdAt: Date;
  approvedAt: Date | null;
  /** Optimistic lock: every save of the business or its setup data checks and bumps it. */
  version: number;
}

export interface MemberProps {
  id: string;
  orgId: string;
  userId: string;
  role: ProviderMemberRole;
  joinedAt: Date;
  /** Set when removed: access ends at once (the membership lookup only sees active members). */
  removedAt: Date | null;
}

/** Steps whose facts live on the business itself (services come from the catalog, team from members). */
export type OwnSetupStep = Exclude<SetupStepKey, 'services' | 'team'>;

/** product.md → Provider onboarding: the pre-set hours of a new business. */
const DEFAULT_HOURS: OpenDay[] = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: '08:00', closes: '17:00' }));
const NO_LINKS: Links = { website: null, instagram: null, facebook: null, googleMaps: null };

/** Waiting for Sernus, or turned down: Sernus reviews exactly what was submitted (decided 2026-12-11). */
const LOCKED: ReadonlySet<ProviderOrgStatus> = new Set(['in_review', 'rejected']);
/** The KTP is only needed until Sernus approves; it is deleted 30 days after. */
const TAKES_OWNER_ID: ReadonlySet<ProviderOrgStatus> = new Set(['draft', 'changes_requested']);

const rule = (code: string, message: string) => new RuleViolationError(code, message);

/**
 * A provider business. It starts as a draft the Owner sets up (9 steps), is submitted for Sernus
 * review and only becomes visible to customers once live (roadmap 3.5). Its setup data (basics,
 * location, photos, hours, links, payment methods, KTP) changes only through the rules here.
 */
export class ProviderOrg extends AggregateRoot {
  private constructor(private props: ProviderOrgProps) {
    super();
  }

  /** A staff account starts a business: a nameless draft, with the starter as its Owner. */
  static start(input: { orgId: string; memberId: string; userId: string; now: Date }): { org: ProviderOrg; owner: MemberProps } {
    const org = new ProviderOrg({
      id: input.orgId,
      name: null,
      details: null,
      yearsExperience: null,
      status: 'draft',
      categoryId: null,
      suggestedCategory: null,
      location: null,
      areaIds: [],
      photos: { coverMediaId: null, profileMediaId: null, galleryMediaIds: [] },
      workingHours: DEFAULT_HOURS.map((d) => ({ ...d })),
      workingHoursSavedAt: null,
      links: { ...NO_LINKS },
      paymentMethods: [],
      ownerId: null,
      timeZone: 'Asia/Jakarta',
      createdAt: input.now,
      approvedAt: null,
      version: 1,
    });
    const owner: MemberProps = { id: input.memberId, orgId: input.orgId, userId: input.userId, role: 'owner', joinedAt: input.now, removedAt: null };
    return { org, owner };
  }

  static restore(props: ProviderOrgProps): ProviderOrg {
    return new ProviderOrg(structuredClone(props));
  }

  /** A copy of everything, for the repository. */
  snapshot(): ProviderOrgProps {
    return structuredClone(this.props);
  }

  get id() { return this.props.id; }
  get name() { return this.props.name; }
  get details() { return this.props.details; }
  get yearsExperience() { return this.props.yearsExperience; }
  get status() { return this.props.status; }
  get categoryId() { return this.props.categoryId; }
  get suggestedCategory() { return this.props.suggestedCategory; }
  get location() { return this.props.location; }
  get areaIds() { return [...this.props.areaIds]; }
  get photos(): Photos { return structuredClone(this.props.photos); }
  get workingHours() { return this.props.workingHours.map((d) => ({ ...d })); }
  get workingHoursSavedAt() { return this.props.workingHoursSavedAt; }
  get links(): Links { return structuredClone(this.props.links); }
  get paymentMethods(): PaymentMethod[] { return structuredClone(this.props.paymentMethods); }
  get ownerId() { return this.props.ownerId; }
  get timeZone() { return this.props.timeZone; }
  get createdAt() { return this.props.createdAt; }
  get approvedAt() { return this.props.approvedAt; }
  get version() { return this.props.version; }
  /** Sernus approved it once: the category can't change any more. */
  get categoryLocked() { return this.props.approvedAt !== null; }
  get isLive() { return this.props.status === 'live' || this.props.status === 'suspended'; }
  /** Not in review or rejected: its setup data and services can change. */
  get isEditable() { return !LOCKED.has(this.props.status); }

  /** Which of its own setup steps are done, from the data each step saves. */
  setupFacts(): Record<OwnSetupStep, boolean> {
    const p = this.props;
    return {
      business_basics: p.name !== null && p.categoryId !== null,
      location: p.location !== null && p.areaIds.length > 0,
      payment: p.paymentMethods.length > 0,
      owner_id: p.ownerId !== null,
      photos: p.photos.coverMediaId !== null && p.photos.profileMediaId !== null,
      working_hours: p.workingHoursSavedAt !== null,
      online_links: Object.values(p.links).some((link) => link?.on === true),
    };
  }

  /** Step 1. `category` is the catalog's answer for the id sent. */
  updateBasics(input: {
    name: string;
    details: string | null;
    yearsExperience: number | null;
    category: { id: string; slug: string };
    suggestedCategory: string | null;
  }): void {
    this.assertEditable();
    if (this.categoryLocked && input.category.id !== this.props.categoryId) {
      throw rule('CATEGORY_LOCKED', 'The category can’t change after approval');
    }
    const isOther = input.category.slug === OTHER_CATEGORY;
    if (isOther && !input.suggestedCategory) {
      throw rule('CATEGORY_SUGGESTION_REQUIRED', 'Say which category you would like');
    }
    Object.assign(this.props, {
      name: input.name,
      details: input.details,
      yearsExperience: input.yearsExperience,
      categoryId: input.category.id,
      suggestedCategory: isOther ? input.suggestedCategory : null,
    });
  }

  /** Step 2. The use case checks the areas are live first. */
  setLocation(input: { address: string; lat: number; lng: number; areaIds: string[] }): void {
    this.assertEditable();
    this.props.location = { address: input.address, lat: input.lat, lng: input.lng };
    this.props.areaIds = [...input.areaIds];
  }

  /** Step 4. The first bank account becomes the main one customers pay into. */
  addBankAccount(id: string, input: { bank: Bank; accountNumber: string; accountHolder: string }): void {
    this.assertEditable();
    const banks = this.banks();
    if (banks.some((b) => b.bank === input.bank && b.accountNumber === input.accountNumber)) {
      throw rule('BANK_ACCOUNT_EXISTS', 'This bank account is already added');
    }
    if (banks.length >= MAX_BANK_ACCOUNTS) {
      throw rule('TOO_MANY_BANK_ACCOUNTS', `At most ${MAX_BANK_ACCOUNTS} bank accounts`);
    }
    this.props.paymentMethods.push({ id, kind: 'bank', ...input, isMain: banks.length === 0 });
  }

  /** Step 4. One QRIS per business: returns the replaced image's media id, to delete. */
  setQris(id: string, mediaId: string): string | null {
    this.assertEditable();
    const current = this.props.paymentMethods.find((m) => m.kind === 'qris');
    if (current?.kind === 'qris') {
      const replaced = current.mediaId;
      current.mediaId = mediaId;
      return replaced === mediaId ? null : replaced;
    }
    this.props.paymentMethods.push({ id, kind: 'qris', mediaId });
    return null;
  }

  makeMainAccount(id: string): void {
    this.assertEditable();
    const target = this.banks().find((b) => b.id === id);
    if (!target) throw new NotFoundError('No such bank account');
    for (const b of this.banks()) b.isMain = b.id === id;
  }

  /** Returns the QRIS image's media id when the QRIS goes, to delete. */
  removePaymentMethod(id: string): string | null {
    this.assertEditable();
    const target = this.props.paymentMethods.find((m) => m.id === id);
    if (!target) throw new NotFoundError('No such payment method');
    if (target.kind === 'bank' && target.isMain && this.banks().length > 1) {
      throw rule('MAIN_ACCOUNT_REMOVAL', 'Make another bank account the main one first');
    }
    if (this.isLive && this.props.paymentMethods.length === 1) {
      throw rule('LAST_PAYMENT_METHOD', 'A live business keeps at least one payment method');
    }
    this.props.paymentMethods = this.props.paymentMethods.filter((m) => m.id !== id);
    return target.kind === 'qris' ? target.mediaId : null;
  }

  /** Step 5. Returns the replaced KTP's media id, to delete. */
  setOwnerId(mediaId: string, now: Date): string | null {
    this.assertEditable();
    if (!TAKES_OWNER_ID.has(this.props.status)) {
      throw rule('OWNER_ID_LOCKED', 'The KTP is only taken before approval');
    }
    const replaced = this.props.ownerId?.mediaId ?? null;
    this.props.ownerId = { mediaId, uploadedAt: now };
    return replaced === mediaId ? null : replaced;
  }

  /** Step 6, every photo at once: what is new (to attach) and what is no longer used (to delete). */
  setPhotos(photos: Photos): { added: string[]; removed: string[] } {
    this.assertEditable();
    const before = photoIds(this.props.photos);
    const after = photoIds(photos);
    this.props.photos = structuredClone(photos);
    return { added: after.filter((id) => !before.includes(id)), removed: before.filter((id) => !after.includes(id)) };
  }

  /** Step 7: the open days (others are off). */
  setWorkingHours(days: OpenDay[], now: Date): void {
    this.assertEditable();
    this.props.workingHours = days.map((d) => ({ ...d })).sort((a, b) => a.weekday - b.weekday);
    this.props.workingHoursSavedAt = now;
  }

  /** Step 8. */
  setLinks(links: Links): void {
    this.assertEditable();
    this.props.links = structuredClone(links);
  }

  /** In review or rejected: nothing changes (closed dates too). */
  assertEditable(): void {
    if (LOCKED.has(this.props.status)) {
      throw rule('BUSINESS_LOCKED', this.props.status === 'in_review' ? 'Sernus is reviewing this business' : 'This business was not approved');
    }
  }

  private banks() {
    return this.props.paymentMethods.filter((m): m is Extract<PaymentMethod, { kind: 'bank' }> => m.kind === 'bank');
  }
}

const photoIds = (p: Photos) => [p.coverMediaId, p.profileMediaId, ...p.galleryMediaIds].filter((id): id is string => id !== null);
