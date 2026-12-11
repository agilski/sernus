import type { ClosedDate, MediaPurpose, ProviderMemberRole, SetupStepKey } from '@sernus/contracts';
import type { MembershipLookup } from '../../src/shared/application/access/membership-lookup.port.js';
import type { CatalogPort } from '../../src/modules/providers/application/ports/catalog.port.js';
import type { ClosedDatesRepository } from '../../src/modules/providers/application/ports/closed-dates.repository.js';
import type { ProviderMedia } from '../../src/modules/providers/application/ports/provider-media.port.js';
import type { ProviderOrgRepository } from '../../src/modules/providers/application/ports/provider-org.repository.js';
import type { SetupFacts } from '../../src/modules/providers/application/ports/setup-facts.port.js';
import { ProviderOrg, type MemberProps } from '../../src/modules/providers/domain/provider-org.js';

/** Businesses and memberships in memory; also the membership lookup the member guard uses. */
export class InMemoryProviderOrgs implements ProviderOrgRepository, MembershipLookup {
  readonly orgs = new Map<string, ProviderOrg>();
  readonly members: MemberProps[] = [];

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

  async save(org: ProviderOrg) {
    const stored = this.orgs.get(org.id);
    if (!stored || stored.version !== org.version) return false;
    this.orgs.set(org.id, ProviderOrg.restore({ ...org.snapshot(), version: org.version + 1 }));
    return true;
  }

  async countMembers(orgId: string) {
    return this.members.filter((m) => m.orgId === orgId && m.removedAt === null).length;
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
  readonly liveAreas = new Set<string>();

  async category(id: string) {
    const slug = this.categories.get(id);
    return slug ? { id, slug } : null;
  }

  async unavailableAreas(ids: readonly string[]) {
    return ids.filter((id) => !this.liveAreas.has(id));
  }

  readonly withListings = new Set<string>();

  async hasListings(orgId: string) {
    return this.withListings.has(orgId);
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
}

/** Every step undone unless set. */
export class FakeSetupFacts implements SetupFacts {
  readonly done = new Set<SetupStepKey>();

  async of() {
    const keys: SetupStepKey[] = ['business_basics', 'location', 'services', 'payment', 'owner_id', 'photos', 'working_hours', 'online_links', 'team'];
    return Object.fromEntries(keys.map((key) => [key, this.done.has(key)])) as Record<SetupStepKey, boolean>;
  }
}
