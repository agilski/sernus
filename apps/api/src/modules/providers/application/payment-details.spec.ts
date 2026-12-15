import { describe, expect, it } from 'vitest';
import { FakeProviderMedia, InMemoryProviderOrgs } from '../../../../test/fakes/providers.fakes.js';
import { ProviderOrg } from '../domain/provider-org.js';
import { ProviderPaymentDetails } from './payment-details.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const QR = '0190a000-0000-7000-8000-000000000091';
const T0 = new Date('2026-12-11T03:00:00.000Z');
const id = (n: number) => `0190a000-0000-7000-8000-00000000080${n}`;

const setup = () => {
  const orgs = new InMemoryProviderOrgs();
  const { org } = ProviderOrg.start({ orgId: ORG, memberId: id(9), userId: id(8), now: T0 });
  orgs.orgs.set(ORG, org);
  const media = new FakeProviderMedia();
  return { orgs, org, media, details: new ProviderPaymentDetails(orgs, media) };
};

describe('ProviderPaymentDetails (where the customer pays, 9.2)', () => {
  it('the main bank account and a link to the QRIS image', async () => {
    const { org, media, details } = setup();
    org.addBankAccount(id(1), { bank: 'bca', accountNumber: '111', accountHolder: 'AC Teknik Jaya' });
    org.addBankAccount(id(2), { bank: 'mandiri', accountNumber: '222', accountHolder: 'AC Teknik Jaya' });
    org.makeMainAccount(id(2));
    org.setQris(id(3), QR);
    media.qrisFiles.add(QR);
    expect(await details.detailsOf(ORG)).toEqual({
      bank: { bank: 'mandiri', accountNumber: '222', accountHolder: 'AC Teknik Jaya' },
      qris: { url: `https://files.test/${QR}`, urlExpiresAt: '2026-12-11T04:00:00.000Z' },
    });
  });

  it('none of either: nothing; a QRIS image that can’t be opened is left out', async () => {
    const { org, details } = setup();
    expect(await details.detailsOf(ORG)).toEqual({ bank: null, qris: null });
    org.setQris(id(3), QR);
    expect((await details.detailsOf(ORG)).qris).toBeNull();
    expect(await details.detailsOf('0190a000-0000-7000-8000-0000000000bb')).toEqual({ bank: null, qris: null });
  });
});
