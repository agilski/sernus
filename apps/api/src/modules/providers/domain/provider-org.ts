import {
  MAX_BANK_ACCOUNTS,
  OTHER_CATEGORY,
  SETUP_STEPS,
  type Bank,
  type CategorySuggestionDeclineReason,
  type FlaggedStep,
  type ReviewAction,
  type OpenDay,
  type PaymentMethodRejectReason,
  type PaymentMethodReview,
  type ProviderMemberRole,
  type ProviderOrgStatus,
  type RejectionReason,
  type SetupStepKey,
} from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';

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

/** No cover photo (owner decided 2027-02-13): the first gallery photo leads the profile and the card. */
export interface Photos {
  profileMediaId: string | null;
  /** In display order. */
  galleryMediaIds: string[];
}

/** `review`: what a live business adds waits for Sernus (13.3) and is never shown to customers meanwhile. */
export type PaymentMethod =
  | { id: string; kind: 'bank'; bank: Bank; accountNumber: string; accountHolder: string; isMain: boolean; review: PaymentMethodReview }
  | { id: string; kind: 'qris'; mediaId: string; review: PaymentMethodReview };

/** What Sernus said when it turned a new payment method down (13.3): shown to the team for 30 days. */
export interface PaymentRejection {
  id: string;
  orgId: string;
  kind: 'bank' | 'qris';
  bank: Bank | null;
  accountNumberLast4: string | null;
  reason: PaymentMethodRejectReason;
  note: string | null;
  adminId: string;
  at: Date;
}

/** Sernus approved a payment method a live business added: customers can pay into it now. */
export type PaymentMethodApproved = DomainEvent<'PaymentMethodApproved', { orgId: string; methodId: string; kind: 'bank' | 'qris'; by: string }>;
/** Sernus turned it down; it is gone. The note stays off the event. */
export type PaymentMethodRejected = DomainEvent<
  'PaymentMethodRejected',
  { orgId: string; methodId: string; kind: 'bank' | 'qris'; reason: PaymentMethodRejectReason; hasNote: boolean; by: string }
>;

/** The Owner submitted the business for Sernus review (again, after changes were asked for). */
export type ProviderSubmitted = DomainEvent<'ProviderSubmitted', { orgId: string; by: string; resubmitted: boolean }>;
/** Sernus approved: the business is live (search, notifications and the KTP deletion follow). */
export type ProviderApproved = DomainEvent<'ProviderApproved', { orgId: string; by: string }>;
/** The flagged step keys only: notes stay in the review history (outbox payloads carry ids and codes). */
export type ProviderChangesRequested = DomainEvent<'ProviderChangesRequested', { orgId: string; by: string; steps: SetupStepKey[] }>;
export type ProviderRejected = DomainEvent<'ProviderRejected', { orgId: string; by: string; reason: RejectionReason }>;
/** Support reopened a rejected business: back to changes requested. */
export type ProviderReopened = DomainEvent<'ProviderReopened', { orgId: string; by: string }>;
/** Sernus suspended a live business (13.3): hidden, no new bookings; its unconfirmed bookings get cancelled. The reason stays off the event. */
export type ProviderSuspended = DomainEvent<'ProviderSuspended', { orgId: string; by: string }>;
export type ProviderReinstated = DomainEvent<'ProviderReinstated', { orgId: string; by: string }>;
/** Sernus moved the business out of Other (13.3); the suggestion text stays off the event. */
export type CategorySuggestionMerged = DomainEvent<'CategorySuggestionMerged', { orgId: string; categoryId: string; by: string }>;
/** Sernus didn't add the suggestion (13.3): the business stays in Other. */
export type CategorySuggestionDeclined = DomainEvent<'CategorySuggestionDeclined', { orgId: string; reason: CategorySuggestionDeclineReason; by: string }>;
export type ReviewEvent = ProviderSubmitted | ProviderApproved | ProviderChangesRequested | ProviderRejected | ProviderReopened | ProviderSuspended | ProviderReinstated;

/** One line of a business's review history (`provider_reviews`), with the notes the events leave out. */
export interface ReviewRecord {
  orgId: string;
  action: ReviewAction;
  actorId: string;
  reason: RejectionReason | null;
  note: string | null;
  steps: FlaggedStep[];
  at: Date;
}

/** Who did it, and when. */
export interface Act {
  by: string;
  now: Date;
}

export interface ProviderOrgProps {
  id: string;
  /** Set in setup step 1. */
  name: string | null;
  details: string | null;
  yearsExperience: number | null;
  /** The profile's Specialties chips, as the provider typed them (at most 6). */
  specialties: string[];
  status: ProviderOrgStatus;
  /** Catalog category id (no relation across schemas); one per provider, locked once approved. */
  categoryId: string | null;
  /** What the provider typed under Other, for Sernus to check. */
  suggestedCategory: string | null;
  /** Sernus didn't add the last suggestion (13.3); cleared when the provider types a new one. */
  suggestionDeclined: { reason: CategorySuggestionDeclineReason; at: Date } | null;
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
  /** An admin fee statement unpaid 7 days past its due date (13.2): no new bookings or quote requests. Billing sets it. */
  bookingsPaused: boolean;
  /** Suspended by Sernus (13.3): the reason the Owner and Admins see on the banner. */
  suspension: { reason: string; at: Date } | null;
  createdAt: Date;
  /** Last submitted for review. */
  submittedAt: Date | null;
  /** First approved: the category locks, and the KTP goes 30 days later. */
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
  /** The Takes jobs switch (the Owner starts with it on, so a one-person business is bookable). */
  takesJobs: boolean;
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
/** Statuses a business can be submitted for review from. */
export const SUBMITTABLE: ReadonlySet<ProviderOrgStatus> = new Set(['draft', 'changes_requested']);
/** product.md → Provider onboarding: the KTP is deleted this long after approval. */
export const KEEP_OWNER_ID_MS = 30 * 24 * 60 * 60 * 1000;

const rule = (code: string, message: string) => new RuleViolationError(code, message);

/**
 * A provider business. It starts as a draft the Owner sets up (9 steps), is submitted for Sernus
 * review and only becomes visible to customers once live (roadmap 3.5). Its setup data (basics,
 * location, photos, hours, links, payment methods, KTP) changes only through the rules here.
 */
export class ProviderOrg extends AggregateRoot {
  #reviewRecords: ReviewRecord[] = [];
  #paymentRejections: PaymentRejection[] = [];

  private constructor(private props: ProviderOrgProps) {
    super();
  }

  /** The review history lines since the last pull; the repository saves them with the events. */
  pullReviewRecords(): ReviewRecord[] {
    const records = this.#reviewRecords;
    this.#reviewRecords = [];
    return records;
  }

  /** Payment method rejections since the last pull; the repository saves them with the events. */
  pullPaymentRejections(): PaymentRejection[] {
    const rejections = this.#paymentRejections;
    this.#paymentRejections = [];
    return rejections;
  }

  /** A staff account starts a business: a nameless draft, with the starter as its Owner. */
  static start(input: { orgId: string; memberId: string; userId: string; now: Date }): { org: ProviderOrg; owner: MemberProps } {
    const org = new ProviderOrg({
      id: input.orgId,
      name: null,
      details: null,
      yearsExperience: null,
      specialties: [],
      status: 'draft',
      categoryId: null,
      suggestedCategory: null,
      suggestionDeclined: null,
      location: null,
      areaIds: [],
      photos: { profileMediaId: null, galleryMediaIds: [] },
      workingHours: DEFAULT_HOURS.map((d) => ({ ...d })),
      workingHoursSavedAt: null,
      links: { ...NO_LINKS },
      paymentMethods: [],
      ownerId: null,
      timeZone: 'Asia/Jakarta',
      bookingsPaused: false,
      suspension: null,
      createdAt: input.now,
      submittedAt: null,
      approvedAt: null,
      version: 1,
    });
    const owner: MemberProps = { id: input.memberId, orgId: input.orgId, userId: input.userId, role: 'owner', joinedAt: input.now, removedAt: null, takesJobs: true };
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
  get specialties() { return [...this.props.specialties]; }
  get status() { return this.props.status; }
  get categoryId() { return this.props.categoryId; }
  get suggestedCategory() { return this.props.suggestedCategory; }
  get suggestionDeclined() { return this.props.suggestionDeclined; }
  get location() { return this.props.location; }
  get areaIds() { return [...this.props.areaIds]; }
  get photos(): Photos { return structuredClone(this.props.photos); }
  get workingHours() { return this.props.workingHours.map((d) => ({ ...d })); }
  get workingHoursSavedAt() { return this.props.workingHoursSavedAt; }
  get links(): Links { return structuredClone(this.props.links); }
  get paymentMethods(): PaymentMethod[] { return structuredClone(this.props.paymentMethods); }
  get ownerId() { return this.props.ownerId; }
  get timeZone() { return this.props.timeZone; }
  /** Live and not paused for an unpaid admin fee statement: Book now and quote requests are open. */
  get acceptsBookings() { return this.isPublic && !this.props.bookingsPaused; }
  get suspension() { return this.props.suspension; }
  get createdAt() { return this.props.createdAt; }
  get submittedAt() { return this.props.submittedAt; }
  get approvedAt() { return this.props.approvedAt; }
  get version() { return this.props.version; }
  /** Sernus approved it once: the category can't change any more. */
  get categoryLocked() { return this.props.approvedAt !== null; }
  get isLive() { return this.props.status === 'live' || this.props.status === 'suspended'; }
  /**
   * Customers see it (search, profile, saving): live only. A suspended business is hidden but its
   * team keeps working (`isLive`).
   */
  get isPublic() { return this.props.status === 'live'; }
  /** Not in review or rejected: its setup data and services can change. */
  get isEditable() { return !LOCKED.has(this.props.status); }

  /** The links customers see: only those the provider turned on. */
  publicLinks(): Record<keyof Links, string | null> {
    const shown = (link: Link | null) => (link?.on ? link.value : null);
    const { website, instagram, facebook, googleMaps } = this.props.links;
    return { website: shown(website), instagram: shown(instagram), facebook: shown(facebook), googleMaps: shown(googleMaps) };
  }

  /** Which of its own setup steps are done, from the data each step saves. */
  setupFacts(): Record<OwnSetupStep, boolean> {
    const p = this.props;
    return {
      business_basics: p.name !== null && p.categoryId !== null,
      location: p.location !== null && p.areaIds.length > 0,
      payment: p.paymentMethods.length > 0,
      owner_id: p.ownerId !== null,
      photos: p.photos.profileMediaId !== null && p.photos.galleryMediaIds.length > 0,
      working_hours: p.workingHoursSavedAt !== null,
      online_links: Object.values(p.links).some((link) => link?.on === true),
    };
  }

  /** Step 1. `category` is the catalog's answer for the id sent. */
  updateBasics(input: {
    name: string;
    details: string | null;
    yearsExperience: number | null;
    specialties: string[];
    /** `hidden`: Sernus hid it (13.3); only a business already in it may keep it. */
    category: { id: string; slug: string; hidden?: boolean };
    suggestedCategory: string | null;
  }): void {
    this.assertEditable();
    if (this.categoryLocked && input.category.id !== this.props.categoryId) {
      throw rule('CATEGORY_LOCKED', 'The category can’t change after approval');
    }
    if (input.category.hidden && input.category.id !== this.props.categoryId) {
      throw rule('CATEGORY_HIDDEN', 'This category is no longer offered');
    }
    const isOther = input.category.slug === OTHER_CATEGORY;
    if (isOther && !input.suggestedCategory) {
      throw rule('CATEGORY_SUGGESTION_REQUIRED', 'Say which category you would like');
    }
    Object.assign(this.props, {
      name: input.name,
      details: input.details,
      yearsExperience: input.yearsExperience,
      specialties: [...input.specialties],
      categoryId: input.category.id,
      suggestedCategory: isOther ? input.suggestedCategory : null,
      // Saving basics in Other needs a suggestion (a decline cleared the last one), so it replaces Sernus's answer.
      suggestionDeclined: null,
    });
  }

  /** Step 2. The use case checks the areas are live first. */
  setLocation(input: { address: string; lat: number; lng: number; areaIds: string[] }): void {
    this.assertEditable();
    this.props.location = { address: input.address, lat: input.lat, lng: input.lng };
    this.props.areaIds = [...input.areaIds];
  }

  /**
   * Step 4. The first bank account becomes the main one customers pay into. Once live, a new one
   * waits for Sernus (13.3, GAP-23) and the old main stays main until it is approved.
   */
  addBankAccount(id: string, input: { bank: Bank; accountNumber: string; accountHolder: string }): void {
    this.assertEditable();
    const banks = this.banks();
    if (banks.some((b) => b.bank === input.bank && b.accountNumber === input.accountNumber)) {
      throw rule('BANK_ACCOUNT_EXISTS', 'This bank account is already added');
    }
    if (banks.length >= MAX_BANK_ACCOUNTS) {
      throw rule('TOO_MANY_BANK_ACCOUNTS', `At most ${MAX_BANK_ACCOUNTS} bank accounts`);
    }
    if (this.isLive) {
      this.props.paymentMethods.push({ id, kind: 'bank', ...input, isMain: false, review: 'pending' });
      return;
    }
    this.props.paymentMethods.push({ id, kind: 'bank', ...input, isMain: banks.length === 0, review: 'approved' });
  }

  /**
   * Step 4. One QRIS per business: returns the replaced image's media id, to delete. Once live the
   * old QRIS goes at once and the new one waits for Sernus (13.3: customers see no QRIS meanwhile),
   * unless the old one is the only approved method left.
   */
  setQris(id: string, mediaId: string): string | null {
    this.assertEditable();
    const current = this.props.paymentMethods.find((m) => m.kind === 'qris');
    if (this.isLive) {
      if (current?.kind === 'qris' && current.mediaId === mediaId) return null;
      if (current?.review === 'approved' && this.approved().length === 1) {
        throw rule('LAST_PAYMENT_METHOD', 'A live business keeps at least one approved payment method');
      }
      this.props.paymentMethods = this.props.paymentMethods.filter((m) => m.kind !== 'qris');
      this.props.paymentMethods.push({ id, kind: 'qris', mediaId, review: 'pending' });
      return current?.kind === 'qris' ? current.mediaId : null;
    }
    if (current?.kind === 'qris') {
      const replaced = current.mediaId;
      current.mediaId = mediaId;
      return replaced === mediaId ? null : replaced;
    }
    this.props.paymentMethods.push({ id, kind: 'qris', mediaId, review: 'approved' });
    return null;
  }

  makeMainAccount(id: string): void {
    this.assertEditable();
    const target = this.banks().find((b) => b.id === id);
    if (!target) throw new NotFoundError('No such bank account');
    if (target.review === 'pending') throw rule('PAYMENT_METHOD_PENDING', 'Sernus checks this account first');
    for (const b of this.banks()) b.isMain = b.id === id;
  }

  /** Returns the QRIS image's media id when the QRIS goes, to delete. */
  removePaymentMethod(id: string): string | null {
    this.assertEditable();
    const target = this.props.paymentMethods.find((m) => m.id === id);
    if (!target) throw new NotFoundError('No such payment method');
    const approvedBanks = this.banks().filter((b) => b.review === 'approved');
    if (target.kind === 'bank' && target.isMain && approvedBanks.length > 1) {
      throw rule('MAIN_ACCOUNT_REMOVAL', 'Make another bank account the main one first');
    }
    if (this.isLive && target.review === 'approved' && this.approved().length === 1) {
      throw rule('LAST_PAYMENT_METHOD', 'A live business keeps at least one approved payment method');
    }
    this.props.paymentMethods = this.props.paymentMethods.filter((m) => m.id !== id);
    return target.kind === 'qris' ? target.mediaId : null;
  }

  /** Sernus approves a payment method a live business added (13.3); a bank account becomes main if none is. */
  approvePaymentMethod(id: string, act: Act): void {
    const target = this.pendingMethod(id);
    target.review = 'approved';
    if (target.kind === 'bank' && !this.banks().some((b) => b.isMain)) target.isMain = true;
    this.raise({ type: 'PaymentMethodApproved', occurredAt: act.now, payload: { orgId: this.id, methodId: id, kind: target.kind, by: act.by } } satisfies PaymentMethodApproved);
  }

  /**
   * Sernus turns a waiting payment method down (13.3): it is removed, and what Sernus said is kept
   * for the team (`pullPaymentRejections`). Returns a QRIS image's media id, to delete.
   */
  rejectPaymentMethod(id: string, input: { rejectionId: string; reason: PaymentMethodRejectReason; note: string | null }, act: Act): string | null {
    const target = this.pendingMethod(id);
    this.props.paymentMethods = this.props.paymentMethods.filter((m) => m.id !== id);
    this.#paymentRejections.push({
      id: input.rejectionId,
      orgId: this.id,
      kind: target.kind,
      bank: target.kind === 'bank' ? target.bank : null,
      accountNumberLast4: target.kind === 'bank' ? target.accountNumber.slice(-4) : null,
      reason: input.reason,
      note: input.note,
      adminId: act.by,
      at: act.now,
    });
    this.raise({
      type: 'PaymentMethodRejected',
      occurredAt: act.now,
      payload: { orgId: this.id, methodId: id, kind: target.kind, reason: input.reason, hasNote: input.note !== null, by: act.by },
    } satisfies PaymentMethodRejected);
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

  /**
   * The Owner submits for Sernus review (OB-06): steps 1 to 5 done, from a draft or after Sernus
   * asked for changes. Nothing can change while in review. `done` is each step's fact now.
   */
  submit(done: Record<SetupStepKey, boolean>, act: Act): void {
    if (!SUBMITTABLE.has(this.props.status)) {
      throw rule('SUBMIT_NOT_ALLOWED', 'Only a draft, or a business Sernus asked to change, can be submitted');
    }
    if (SETUP_STEPS.some((s) => s.required && !done[s.key])) {
      throw rule('SETUP_INCOMPLETE', 'Finish the required setup steps first');
    }
    const resubmitted = this.props.status === 'changes_requested';
    this.props.status = 'in_review';
    this.props.submittedAt = act.now;
    this.emit<ProviderSubmitted>('ProviderSubmitted', act.now, { orgId: this.id, by: act.by, resubmitted });
    this.record('submitted', act);
  }

  /** Sernus approves (OB-07): live, visible to customers. */
  approve(act: Act): void {
    this.assertInReview();
    this.props.status = 'live';
    this.props.approvedAt ??= act.now;
    this.emit<ProviderApproved>('ProviderApproved', act.now, { orgId: this.id, by: act.by });
    this.record('approved', act);
  }

  /** Sernus asks for changes (OB-08): editable again; the Owner fixes the flagged steps and resubmits. */
  requestChanges(input: { steps: FlaggedStep[]; note: string | null }, act: Act): void {
    this.assertInReview();
    this.props.status = 'changes_requested';
    this.emit<ProviderChangesRequested>('ProviderChangesRequested', act.now, { orgId: this.id, by: act.by, steps: input.steps.map((s) => s.step) });
    this.record('changes_requested', act, { note: input.note, steps: input.steps.map((s) => ({ ...s })) });
  }

  /** Sernus rejects for clear abuse (OB-09): stays hidden and locked; only support can reopen it. */
  reject(input: { reason: RejectionReason; note: string | null }, act: Act): void {
    this.assertInReview();
    this.props.status = 'rejected';
    this.emit<ProviderRejected>('ProviderRejected', act.now, { orgId: this.id, by: act.by, reason: input.reason });
    this.record('rejected', act, { reason: input.reason, note: input.note });
  }

  /** Support reopens a rejected business: back to changes requested, so the Owner can fix and resubmit. */
  reopen(note: string, act: Act): void {
    if (this.props.status !== 'rejected') throw rule('NOT_REJECTED', 'Only a rejected business can be reopened');
    this.props.status = 'changes_requested';
    this.emit<ProviderReopened>('ProviderReopened', act.now, { orgId: this.id, by: act.by });
    this.record('reopened', act, { note });
  }

  /** Sernus suspends a live business (SA-02): hidden from customers, no new bookings; the team keeps working. */
  suspend(input: { reason: string }, act: Act): void {
    if (this.props.status !== 'live') throw rule('NOT_LIVE', 'Only a live business can be suspended');
    this.props.status = 'suspended';
    this.props.suspension = { reason: input.reason, at: act.now };
    this.emit<ProviderSuspended>('ProviderSuspended', act.now, { orgId: this.id, by: act.by });
    this.record('suspended', act, { note: input.reason });
  }

  /**
   * Sernus moves the business out of Other into a listed category (13.3), whatever its status (the
   * category lock is for the business, not Sernus). `seen` is the suggestion the admin read.
   */
  mergeSuggestion(input: { seen: string; category: { id: string; slug: string; hidden?: boolean } }, act: Act): void {
    this.assertSuggestion(input.seen);
    if (input.category.slug === OTHER_CATEGORY) throw rule('CATEGORY_SUGGESTION_TARGET', 'Pick a listed category, not Other');
    if (input.category.hidden) throw rule('CATEGORY_HIDDEN', 'This category is hidden');
    Object.assign(this.props, { categoryId: input.category.id, suggestedCategory: null, suggestionDeclined: null });
    this.raise({ type: 'CategorySuggestionMerged', occurredAt: act.now, payload: { orgId: this.id, categoryId: input.category.id, by: act.by } } satisfies CategorySuggestionMerged);
  }

  /** Sernus doesn't add the suggestion (13.3): the business stays in Other and may suggest again. */
  declineSuggestion(input: { seen: string; reason: CategorySuggestionDeclineReason }, act: Act): void {
    this.assertSuggestion(input.seen);
    Object.assign(this.props, { suggestedCategory: null, suggestionDeclined: { reason: input.reason, at: act.now } });
    this.raise({ type: 'CategorySuggestionDeclined', occurredAt: act.now, payload: { orgId: this.id, reason: input.reason, by: act.by } } satisfies CategorySuggestionDeclined);
  }

  private assertSuggestion(seen: string): void {
    const current = this.props.suggestedCategory;
    if (current === null) throw rule('NO_CATEGORY_SUGGESTION', 'This business has no category suggestion');
    if (current !== seen) throw new ConflictError('The business changed its suggestion meanwhile; reload');
  }

  /** Sernus reinstates it (SA-04): live again. */
  reinstate(act: Act): void {
    if (this.props.status !== 'suspended') throw rule('NOT_SUSPENDED', 'This business isn’t suspended');
    this.props.status = 'live';
    this.props.suspension = null;
    this.emit<ProviderReinstated>('ProviderReinstated', act.now, { orgId: this.id, by: act.by });
    this.record('reinstated', act);
  }

  /** 30 days after approval the KTP goes: returns its media id to delete, or null when not due (or gone). */
  forgetOwnerId(now: Date): string | null {
    const approvedAt = this.props.approvedAt;
    if (!this.props.ownerId || !approvedAt || now.getTime() - approvedAt.getTime() < KEEP_OWNER_ID_MS) return null;
    const { mediaId } = this.props.ownerId;
    this.props.ownerId = null;
    return mediaId;
  }

  /** In review or rejected: nothing changes (closed dates too). */
  assertEditable(): void {
    if (LOCKED.has(this.props.status)) {
      throw rule('BUSINESS_LOCKED', this.props.status === 'in_review' ? 'Sernus is reviewing this business' : 'This business was not approved');
    }
  }

  private assertInReview(): void {
    if (this.props.status !== 'in_review') throw rule('NOT_IN_REVIEW', 'This business isn’t waiting for review');
  }

  private record(action: ReviewAction, act: Act, extra: Partial<Pick<ReviewRecord, 'reason' | 'note' | 'steps'>> = {}): void {
    this.#reviewRecords.push({ orgId: this.id, action, actorId: act.by, reason: null, note: null, steps: [], ...extra, at: act.now });
  }

  private emit<E extends ReviewEvent>(type: E['type'], occurredAt: Date, payload: E['payload']): void {
    this.raise({ type, occurredAt, payload });
  }

  private pendingMethod(id: string): PaymentMethod {
    const target = this.props.paymentMethods.find((m) => m.id === id);
    if (!target) throw new NotFoundError('No such payment method');
    if (target.review !== 'pending') throw rule('PAYMENT_METHOD_NOT_PENDING', 'Sernus already approved this payment method');
    return target;
  }

  private approved() {
    return this.props.paymentMethods.filter((m) => m.review === 'approved');
  }

  private banks() {
    return this.props.paymentMethods.filter((m): m is Extract<PaymentMethod, { kind: 'bank' }> => m.kind === 'bank');
  }
}

const photoIds = (p: Photos) => [p.profileMediaId, ...p.galleryMediaIds].filter((id): id is string => id !== null);
