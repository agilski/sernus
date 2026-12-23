import { FakeClock, InMemoryAddressBooks, InMemorySavedProviders, InMemoryUserAccounts } from '../../../../test/fakes/identity.fakes.js';
import { CustomerDirectory } from './customer-directory.js';

const T0 = new Date('2026-12-11T03:00:00.000Z');
const ANA = '0193a1b2-0000-7000-8000-000000000001';
const BUDI = '0193a1b2-0000-7000-8000-000000000002';
const ORG_A = '0193a1b2-0000-7000-8000-0000000000a1';
const ORG_B = '0193a1b2-0000-7000-8000-0000000000a2';
const ORG_C = '0193a1b2-0000-7000-8000-0000000000a3';

const setup = () => {
  const books = new InMemoryAddressBooks();
  const saved = new InMemorySavedProviders();
  const clock = new FakeClock(T0);
  return { books, saved, clock, directory: new CustomerDirectory(books, saved, clock, new InMemoryUserAccounts()) };
};

describe('Banned for booking and chat (roadmap 13.3)', () => {
  it('an account that is gone counts as banned: it can do nothing', async () => {
    const { directory } = setup();
    expect(await directory.isBanned(ANA)).toBe(true);
  });
});

describe('A saved address for search (roadmap 4.1)', () => {
  it("gives the customer's own address, never another customer's", async () => {
    const { books, directory } = setup();
    const id = '0193a1b2-0000-7000-8000-0000000000e1';
    await books.change(ANA, (book) => book.add({ id, label: 'Home', address: 'Jl. Melati 5, Bekasi', lat: -6.2383, lng: 106.9756, now: T0 }));
    expect(await directory.addressOf(ANA, id)).toEqual({ label: 'Home', address: 'Jl. Melati 5, Bekasi', lat: -6.2383, lng: 106.9756 });
    expect(await directory.addressOf(BUDI, id)).toBeNull();
    expect(await directory.addressOf(ANA, '0193a1b2-0000-7000-8000-0000000000e2')).toBeNull();
  });
});

describe('Saved providers (roadmap 4.1)', () => {
  it('saves a provider once and lists the newest first', async () => {
    const { directory, clock } = setup();
    await directory.saveProvider(ANA, ORG_A);
    clock.advanceMinutes(1);
    await directory.saveProvider(ANA, ORG_B);
    clock.advanceMinutes(1);
    await directory.saveProvider(ANA, ORG_A);
    expect(await directory.savedProviders(ANA)).toEqual([ORG_B, ORG_A]);
    expect(await directory.savedProviders(BUDI)).toEqual([]);
  });

  it('unsaves; unsaving one that was never saved is fine', async () => {
    const { directory } = setup();
    await directory.saveProvider(ANA, ORG_A);
    await directory.unsaveProvider(ANA, ORG_A);
    await directory.unsaveProvider(ANA, ORG_B);
    expect(await directory.savedProviders(ANA)).toEqual([]);
  });

  it('says which of some providers the customer saved (the hearts on a page of results)', async () => {
    const { directory } = setup();
    await directory.saveProvider(ANA, ORG_A);
    await directory.saveProvider(BUDI, ORG_B);
    expect(await directory.savedAmong(ANA, [ORG_A, ORG_B, ORG_C])).toEqual(new Set([ORG_A]));
    expect(await directory.savedAmong(ANA, [])).toEqual(new Set());
  });
});
