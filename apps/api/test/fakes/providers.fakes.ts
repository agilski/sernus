import type { ClosedDate, MediaPurpose, ProviderListing, ProviderMemberRole, ProviderOrgStatus, PublicListing, PublicPhoto, PublicWarranty, SetupStepKey } from '@sernus/contracts';
import type { AdminAuditRecord } from '../../src/shared/application/admin-audit.port.js';
import type { DomainEvent } from '../../src/shared/domain/domain-event.js';
import type { MembershipLookup } from '../../src/shared/application/access/membership-lookup.port.js';
import type { CatalogPort } from '../../src/modules/providers/application/ports/catalog.port.js';
import type { Customers } from '../../src/modules/providers/application/ports/customers.port.js';
import type { ClosedDatesRepository } from '../../src/modules/providers/application/ports/closed-dates.repository.js';
import type { ProviderMedia } from '../../src/modules/providers/application/ports/provider-media.port.js';
import type { ListedProvider, MapPoint, ProviderSearch, SearchFilter } from '../../src/modules/providers/application/ports/provider-search.port.js';
import type { ProviderOrgRepository } from '../../src/modules/providers/application/ports/provider-org.repository.js';
import type { ReviewHistory } from '../../src/modules/providers/application/ports/review-history.port.js';
import type { SetupFacts } from '../../src/modules/providers/application/ports/setup-facts.port.js';
import { ProviderOrg, type MemberProps, type PaymentRejection } from '../../src/modules/providers/domain/provider-org.js';
import type { ReviewRecord } from '../../src/modules/providers/domain/review-history.js';

/**
 * Businesses and memberships in memory; also the membership lookup the member guard uses and the
 * review history. A save keeps its events, review lines and admin log entries, like the Prisma one.
 */
export class InMemoryProviderOrgs implements ProviderOrgRepository, MembershipLookup, ReviewHistory {
  readonly orgs = new Map<string, ProviderOrg>();
  readonly members: MemberProps[] = [];
  readonly events: DomainEvent[] = [];
  readonly reviews: ReviewRecord[] = [];
  readonly audit: AdminAuditRecord[] = [];
  readonly paymentRejections: PaymentRejection[] = [];
  /** When each payment method was first saved (the Prisma `created_at`), for the Payment review order. */
  readonly methodAddedAt = new Map<string, number>();
  #saves = 0;

  async start(org: ProviderOrg, owner: MemberProps) {
    if (await this.findActive(owner.userId)) return false;
    this.orgs.set(org.id, ProviderOrg.restore(org.snapshot()));
    this.members.push({ ...owner });
    return true;
  }

  async get(orgId: string) {
    const org = this.orgs.get(orgId);
    return org ? ProviderOrg.restore(org.snapshot()) : null;
  }

  async save(org: ProviderOrg, audit: readonly AdminAuditRecord[] = []) {
    const stored = this.orgs.get(org.id);
    if (!stored || stored.version !== org.version) return false;
    this.orgs.set(org.id, ProviderOrg.restore({ ...org.snapshot(), version: org.version + 1 }));
    const events = org.pullEvents();
    this.events.push(...events);
    this.reviews.push(...org.pullReviewRecords());
    this.paymentRejections.push(...org.pullPaymentRejections());
    this.#saves += 1;
    for (const m of org.paymentMethods) if (!this.methodAddedAt.has(m.id)) this.methodAddedAt.set(m.id, this.#saves);
    this.audit.push(...audit.map((a) => ({ ...a })));
    return true;
  }

  async withPendingPaymentMethods(limit: number) {
    const oldest = (o: ProviderOrg) => Math.min(...o.paymentMethods.filter((m) => m.review === 'pending').map((m) => this.methodAddedAt.get(m.id) ?? 0));
    return [...this.orgs.values()]
      .filter((o) => o.paymentMethods.some((m) => m.review === 'pending'))
      .sort((a, b) => oldest(a) - oldest(b))
      .slice(0, limit)
      .map((o) => ProviderOrg.restore(o.snapshot()));
  }

  async withCategorySuggestions(limit: number) {
    return [...this.orgs.values()]
      .filter((o) => o.suggestedCategory !== null && o.status !== 'rejected')
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .slice(0, limit)
      .map((o) => ProviderOrg.restore(o.snapshot()));
  }

  async paymentRejectionsSince(orgId: string, since: Date) {
    return this.paymentRejections
      .filter((r) => r.orgId === orgId && r.at >= since)
      .sort((a, b) => b.at.getTime() - a.at.getTime() || b.id.localeCompare(a.id))
      .map((r) => ({ ...r }));
  }

  async deletePaymentRejectionsBefore(cutoff: Date) {
    const before = this.paymentRejections.length;
    for (let i = this.paymentRejections.length - 1; i >= 0; i--) if (this.paymentRejections[i]!.at < cutoff) this.paymentRejections.splice(i, 1);
    return before - this.paymentRejections.length;
  }

  async ownerOf(orgId: string) {
    return this.members.find((m) => m.orgId === orgId && m.role === 'owner' && m.removedAt === null)?.userId ?? null;
  }

  async list(statuses: readonly ProviderOrgStatus[] | null, limit: number) {
    const time = (d: Date | null) => d?.getTime() ?? Infinity;
    return [...this.orgs.values()]
      .filter((o) => statuses === null || statuses.includes(o.status))
      .sort((a, b) => time(a.submittedAt) - time(b.submittedAt) || b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((o) => ProviderOrg.restore(o.snapshot()));
  }

  async withOwnerIdApprovedBefore(cutoff: Date) {
    return [...this.orgs.values()].filter((o) => o.ownerId && o.approvedAt && o.approvedAt < cutoff).map((o) => o.id);
  }

  async history(orgId: string) {
    return this.reviews.filter((r) => r.orgId === orgId);
  }

  async countMembers(orgId: string) {
    return this.members.filter((m) => m.orgId === orgId && m.removedAt === null).length;
  }

  async countJobTakers(orgId: string) {
    return this.members.filter((m) => m.orgId === orgId && m.removedAt === null && (m.role === 'operator' || m.takesJobs)).length;
  }

  async findActive(userId: string): Promise<{ orgId: string; role: ProviderMemberRole } | null> {
    const member = this.members.find((m) => m.userId === userId && m.removedAt === null);
    return member ? { orgId: member.orgId, role: member.role } : null;
  }

  /** Changes a stored business directly (a Sernus decision, another member's save). */
  update(orgId: string, change: Partial<ReturnType<ProviderOrg['snapshot']>>) {
    const stored = this.orgs.get(orgId)!;
    this.orgs.set(orgId, ProviderOrg.restore({ ...stored.snapshot(), ...change }));
  }
}

export class InMemoryClosedDates implements ClosedDatesRepository {
  readonly dates = new Map<string, ClosedDate[]>();

  async list(orgId: string, from: string) {
    return (this.dates.get(orgId) ?? []).filter((d) => d.date >= from).sort((a, b) => a.date.localeCompare(b.date));
  }

  async put(orgId: string, closed: ClosedDate) {
    const rest = (this.dates.get(orgId) ?? []).filter((d) => d.date !== closed.date);
    this.dates.set(orgId, [...rest, { ...closed }]);
  }

  async remove(orgId: string, date: string) {
    this.dates.set(orgId, (this.dates.get(orgId) ?? []).filter((d) => d.date !== date));
  }
}

/** Categories and live areas the test names. */
export class FakeCatalog implements CatalogPort {
  readonly categories = new Map<string, string>();
  readonly hiddenCategories = new Set<string>();
  readonly liveAreas = new Set<string>();

  async category(id: string) {
    const slug = this.categories.get(id);
    return slug ? { id, slug, hidden: this.hiddenCategories.has(id) } : null;
  }

  async unavailableAreas(ids: readonly string[]) {
    return ids.filter((id) => !this.liveAreas.has(id));
  }

  /** Areas Sernus hid (13.3). */
  readonly hiddenAreaIds = new Set<string>();

  async hiddenAreas(ids: readonly string[]) {
    return ids.filter((id) => this.hiddenAreaIds.has(id));
  }

  readonly withListings = new Set<string>();
  readonly listingsByOrg = new Map<string, ProviderListing[]>();

  async hasListings(orgId: string) {
    return this.withListings.has(orgId);
  }

  async listings(orgId: string) {
    return this.listingsByOrg.get(orgId) ?? [];
  }

  /** Category names by id, for text search. */
  readonly categoryNames = new Map<string, string>();
  /** Active services customers see, by business. */
  readonly publicListings = new Map<string, PublicListing[]>();
  readonly publicWarranties = new Map<string, PublicWarranty[]>();
  /** City boundaries, as tests on a point. */
  readonly boundaries: { areaId: string; contains: (lat: number, lng: number) => boolean }[] = [];

  async areaAt(lat: number, lng: number) {
    return this.boundaries.find((b) => b.contains(lat, lng))?.areaId ?? null;
  }

  async publicWarrantiesOf(orgId: string) {
    return this.publicWarranties.get(orgId) ?? [];
  }

  async publicListingsOf(orgIds: readonly string[]) {
    return new Map(orgIds.map((id) => [id, this.publicListings.get(id) ?? []]));
  }

  async servicesMatching(text: string, limit: number) {
    const needle = text.toLowerCase();
    return [...this.publicListings]
      .flatMap(([orgId, listings]) => listings.map((l) => ({ orgId, title: l.title })))
      .filter((m) => m.title.toLowerCase().includes(needle))
      .slice(0, limit);
  }

  async categoriesMatching(text: string) {
    return [...this.categoryNames].filter(([, name]) => name.toLowerCase().includes(text.toLowerCase())).map(([id]) => id);
  }
}

/** Records attaches and removals; refuses files the test marks as someone else's. */
export class FakeProviderMedia implements ProviderMedia {
  readonly attached: { mediaId: string; by: string; orgId: string; purposes: readonly MediaPurpose[] }[] = [];
  readonly removed: string[] = [];
  readonly notMine = new Set<string>();

  async attach(mediaId: string, input: { by: string; orgId: string; purposes: readonly MediaPurpose[] }) {
    if (this.notMine.has(mediaId)) throw new Error('Only the uploader can use this file');
    this.attached.push({ mediaId, ...input });
  }

  async remove(mediaIds: readonly string[]) {
    this.removed.push(...mediaIds);
  }

  /** Files the test makes fail to delete. */
  readonly failing = new Set<string>();
  readonly deleted: string[] = [];

  async deleteNow(mediaId: string) {
    if (this.failing.has(mediaId)) throw new Error('storage unavailable');
    this.deleted.push(mediaId);
  }

  /** Ready photos anyone may see; links expire at a fixed test time. */
  readonly publicFiles = new Set<string>();

  async publicPhotos(_orgId: string, mediaIds: readonly string[]) {
    const photos = new Map<string, PublicPhoto>();
    for (const id of mediaIds) if (this.publicFiles.has(id)) photos.set(id, { id, url: `https://files.test/${id}`, thumbnailUrl: `https://files.test/${id}/thumb` });
    return { photos, expiresAt: photos.size > 0 ? '2026-12-11T04:00:00.000Z' : null };
  }

  /** QRIS images that can be opened. */
  readonly qrisFiles = new Set<string>();

  async qrisLink(_orgId: string, mediaId: string) {
    return this.qrisFiles.has(mediaId) ? { url: `https://files.test/${mediaId}`, urlExpiresAt: '2026-12-11T04:00:00.000Z' } : null;
  }
}

/** Customers' saved addresses (`userId:addressId`) and saved providers, newest first. */
export class FakeCustomers implements Customers {
  readonly addresses = new Map<string, { label: string; lat: number; lng: number }>();
  readonly saved: { userId: string; orgId: string }[] = [];

  async addressOf(userId: string, addressId: string) {
    return this.addresses.get(`${userId}:${addressId}`) ?? null;
  }

  async saveProvider(userId: string, orgId: string) {
    if (!this.saved.some((r) => r.userId === userId && r.orgId === orgId)) this.saved.unshift({ userId, orgId });
  }

  async unsaveProvider(userId: string, orgId: string) {
    const i = this.saved.findIndex((r) => r.userId === userId && r.orgId === orgId);
    if (i >= 0) this.saved.splice(i, 1);
  }

  async savedProviders(userId: string) {
    return this.saved.filter((r) => r.userId === userId).map((r) => r.orgId);
  }

  async savedAmong(userId: string, orgIds: readonly string[]) {
    return new Set(this.saved.filter((r) => r.userId === userId && orgIds.includes(r.orgId)).map((r) => r.orgId));
  }
}

/** Great-circle distance in metres (the Prisma search measures on the WGS 84 spheroid). */
const metres = (a: MapPoint, b: MapPoint) => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return Math.round(2 * 6_371_008.8 * Math.asin(Math.sqrt(h)));
};

/** Search over the in-memory businesses, with the Prisma search's rules: live only, nearest or A–Z. */
export class InMemoryProviderSearch implements ProviderSearch {
  constructor(private readonly orgs: InMemoryProviderOrgs) {}

  private live(from: MapPoint | null): ListedProvider[] {
    return [...this.orgs.orgs.values()]
      .filter((o) => o.status === 'live')
      .map((o) => ({
        id: o.id,
        name: o.name!,
        categoryId: o.categoryId!,
        areaIds: o.areaIds,
        leadMediaId: o.photos.galleryMediaIds[0] ?? null,
        profileMediaId: o.photos.profileMediaId,
        distanceMeters: from && o.location ? metres(from, o.location) : null,
        timeZone: o.timeZone,
      }));
  }

  async search(filter: SearchFilter) {
    const text = filter.text;
    return this.live(filter.from)
      .filter((p) => !filter.categoryId || p.categoryId === filter.categoryId)
      .filter((p) => filter.areaIds.length === 0 || p.areaIds.some((a) => filter.areaIds.includes(a)))
      .filter((p) => !text || p.name.toLowerCase().includes(text.text.toLowerCase()) || text.orgIds.includes(p.id) || text.categoryIds.includes(p.categoryId))
      .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      .slice(filter.offset, filter.offset + filter.limit);
  }

  async find(orgIds: readonly string[], from: MapPoint | null) {
    return this.live(from).filter((p) => orgIds.includes(p.id));
  }

  async namesMatching(text: string, limit: number) {
    return this.live(null)
      .filter((p) => p.name.toLowerCase().includes(text.toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, limit)
      .map(({ id, name }) => ({ id, name }));
  }

  async liveAmong(orgIds: readonly string[]) {
    return this.live(null).filter((p) => orgIds.includes(p.id)).map((p) => p.id);
  }
}

/** Every step undone unless set. */
export class FakeSetupFacts implements SetupFacts {
  readonly done = new Set<SetupStepKey>();

  async of() {
    const keys: SetupStepKey[] = ['business_basics', 'location', 'services', 'payment', 'owner_id', 'photos', 'working_hours', 'online_links', 'team'];
    return Object.fromEntries(keys.map((key) => [key, this.done.has(key)])) as Record<SetupStepKey, boolean>;
  }
}
