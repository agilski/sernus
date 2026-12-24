import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeCatalog, InMemoryProviderOrgs } from '../../../../test/fakes/providers.fakes.js';
import { ProviderOrg } from '../domain/provider-org.js';
import { CategorySuggestionsUseCase } from './category-suggestions.js';

const T0 = new Date('2026-12-24T03:00:00.000Z');
const id = (n: number) => `0193a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const OTHER = id(800);
const AC = id(801);
const POOL = id(802);
const HIDDEN = id(803);
const admin = { userId: id(990) };

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code;
  }
  throw new Error('expected a refusal');
};

const setup = () => {
  const orgs = new InMemoryProviderOrgs();
  const catalog = new FakeCatalog();
  catalog.categories.set(OTHER, 'other').set(AC, 'ac').set(POOL, 'pool_cleaning').set(HIDDEN, 'spa');
  catalog.hiddenCategories.add(HIDDEN);
  const business = (n: number, o: { suggestion?: string | null; categoryId?: string; created?: Date; status?: 'live' | 'draft' | 'rejected' } = {}) => {
    const { org } = ProviderOrg.start({ orgId: id(n), memberId: id(n + 100), userId: id(n + 200), now: o.created ?? T0 });
    orgs.orgs.set(org.id, ProviderOrg.restore({ ...org.snapshot(), name: `Business ${n}`, status: o.status ?? 'live', categoryId: o.categoryId ?? OTHER, suggestedCategory: o.suggestion === undefined ? 'Pool cleaning' : o.suggestion }));
    return org.id;
  };
  return { orgs, business, suggestions: new CategorySuggestionsUseCase(orgs, catalog, new FakeClock(T0)) };
};

describe('"Other" suggestions (S01 Categories, 13.3)', () => {
  it('lists businesses in Other with a suggestion, oldest business first; rejected ones and those without a suggestion left out', async () => {
    const s = setup();
    const newer = s.business(1, { suggestion: 'Pond cleaning' });
    const older = s.business(2, { created: new Date('2026-12-01T00:00:00Z'), status: 'draft' });
    s.business(3, { suggestion: null });
    s.business(4, { status: 'rejected' });
    expect(await s.suggestions.list()).toEqual([
      { orgId: older, businessName: 'Business 2', status: 'draft', suggestion: 'Pool cleaning', createdAt: '2026-12-01T00:00:00.000Z' },
      { orgId: newer, businessName: 'Business 1', status: 'live', suggestion: 'Pond cleaning', createdAt: T0.toISOString() },
    ]);
  });

  it('merge moves the business into the category and logs it (no suggestion text in the log)', async () => {
    const s = setup();
    const org = s.business(1);
    await s.suggestions.merge(admin, org, { suggestion: 'Pool cleaning', categoryId: POOL });
    expect(s.orgs.orgs.get(org)).toMatchObject({ categoryId: POOL, suggestedCategory: null });
    expect(s.orgs.audit).toEqual([
      { adminId: admin.userId, action: 'provider.category_suggestion_merged', targetType: 'provider', targetId: org, details: { categoryId: POOL }, at: T0 },
    ]);
    expect(await s.suggestions.list()).toEqual([]);
  });

  it('decline keeps it in Other and logs the reason', async () => {
    const s = setup();
    const org = s.business(1);
    await s.suggestions.decline(admin, org, { suggestion: 'Pool cleaning', reason: 'existing_fits' });
    expect(s.orgs.orgs.get(org)).toMatchObject({ categoryId: OTHER, suggestedCategory: null, suggestionDeclined: { reason: 'existing_fits', at: T0 } });
    expect(s.orgs.audit.map((a) => [a.action, a.details])).toEqual([['provider.category_suggestion_declined', { reason: 'existing_fits' }]]);
  });

  it('refuses an unknown, hidden or Other category, a changed suggestion and an unknown business', async () => {
    const s = setup();
    const org = s.business(1);
    expect(await codeOf(s.suggestions.merge(admin, org, { suggestion: 'Pool cleaning', categoryId: id(899) }))).toBe('CATEGORY_UNKNOWN');
    expect(await codeOf(s.suggestions.merge(admin, org, { suggestion: 'Pool cleaning', categoryId: HIDDEN }))).toBe('CATEGORY_HIDDEN');
    expect(await codeOf(s.suggestions.merge(admin, org, { suggestion: 'Pool cleaning', categoryId: OTHER }))).toBe('CATEGORY_SUGGESTION_TARGET');
    expect(await codeOf(s.suggestions.decline(admin, org, { suggestion: 'Pool', reason: 'other' }))).toBe('CONFLICT');
    expect(await codeOf(s.suggestions.decline(admin, id(77), { suggestion: 'Pool', reason: 'other' }))).toBe('NOT_FOUND');
    expect(s.orgs.audit).toEqual([]);
  });
});
