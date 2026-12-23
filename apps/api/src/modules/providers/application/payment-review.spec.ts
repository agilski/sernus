import type { ProviderMemberRole } from '@sernus/contracts';
import { policyFor } from '../../../shared/application/access/provider-policy.js';
import { ConflictError, NotFoundError } from '../../../shared/domain/errors.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeCatalog, FakeProviderMedia, InMemoryProviderOrgs } from '../../../../test/fakes/providers.fakes.js';
import { FakeAccountNames } from '../../../../test/fakes/team.fakes.js';
import { ProviderOrg } from '../domain/provider-org.js';
import { ApprovePaymentMethodUseCase, ForgetPaymentRejectionsUseCase, RecentPaymentRejectionsUseCase, RejectPaymentMethodUseCase } from './payment-review.js';
import { AddBankAccountUseCase, SetQrisUseCase } from './payment-methods.use-case.js';
import { ListProvidersUseCase, GetProviderReviewUseCase } from './review.use-case.js';
import { ProviderPaymentDetails } from './payment-details.js';

const T0 = new Date('2026-12-24T03:00:00.000Z');
const id = (n: number) => `0193a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ORG = id(1);
const users: Record<ProviderMemberRole, string> = { owner: id(901), admin: id(902), operator: id(903) };
const sernus = { userId: id(990) };
const MAIN = { bank: 'bca' as const, accountNumber: '1234567890', accountHolder: 'Budi Santoso' };
const NEW = { bank: 'mandiri' as const, accountNumber: '5550001111', accountHolder: 'Budi Santoso' };

/** A live business with an approved main account (from setup). */
const setup = () => {
  const orgs = new InMemoryProviderOrgs();
  const clock = new FakeClock(T0);
  const media = new FakeProviderMedia();
  const business = (n: number, ownerId: string) => {
    const { org, owner } = ProviderOrg.start({ orgId: id(n), memberId: id(n + 100), userId: ownerId, now: T0 });
    org.addBankAccount(id(n + 50), MAIN);
    orgs.orgs.set(org.id, ProviderOrg.restore({ ...org.snapshot(), name: `Business ${n}`, status: 'live', approvedAt: T0 }));
    orgs.members.push(owner);
    return org.id;
  };
  business(1, users.owner);
  const as = (role: ProviderMemberRole) => {
    const context = { userId: users[role], orgId: ORG, role };
    return { ...context, policy: policyFor(context) };
  };
  const review = new GetProviderReviewUseCase(orgs, orgs, new FakeCatalog(), new FakeAccountNames());
  return {
    orgs,
    clock,
    media,
    business,
    as,
    addBank: new AddBankAccountUseCase(orgs),
    setQris: new SetQrisUseCase(orgs, media),
    list: new ListProvidersUseCase(orgs),
    approve: new ApprovePaymentMethodUseCase(orgs, clock, review),
    reject: new RejectPaymentMethodUseCase(orgs, media, clock, review),
    recent: new RecentPaymentRejectionsUseCase(orgs, clock),
    forget: new ForgetPaymentRejectionsUseCase(orgs, clock),
    details: new ProviderPaymentDetails(orgs, media),
  };
};
const waitingId = (methods: { id: string; review: string }[]) => methods.find((m) => m.review === 'pending')!.id;

describe('Payment method re-review (13.3, GAP-23)', () => {
  it('a new account waits; customers keep paying into the old main; Sernus approves it (logged)', async () => {
    const s = setup();
    const methodId = waitingId(await s.addBank.execute(s.as('owner'), NEW));
    expect((await s.details.detailsOf(ORG)).bank).toMatchObject({ bank: 'bca' });

    const view = await s.approve.execute(sernus, ORG, methodId);
    expect(view.paymentMethods.find((m) => m.id === methodId)).toMatchObject({ review: 'approved', accountNumberLast4: '1111' });
    expect(s.orgs.audit).toEqual([
      { adminId: sernus.userId, action: 'provider.payment_method_approved', targetType: 'provider', targetId: ORG, details: { methodId, kind: 'bank' }, at: T0 },
    ]);
    expect(s.orgs.events.map((e) => e.type)).toEqual(['PaymentMethodApproved']);
  });

  it('a waiting QRIS is never given to customers; once approved it is', async () => {
    const s = setup();
    s.media.qrisFiles.add(id(60));
    const methodId = waitingId(await s.setQris.execute(s.as('owner'), { mediaId: id(60) }));
    expect((await s.details.detailsOf(ORG)).qris).toBeNull();
    await s.approve.execute(sernus, ORG, methodId);
    expect((await s.details.detailsOf(ORG)).qris).not.toBeNull();
  });

  it('rejecting removes it, deletes a QRIS image, and the team reads what Sernus said for 30 days', async () => {
    const s = setup();
    const qrisId = waitingId(await s.setQris.execute(s.as('owner'), { mediaId: id(60) }));
    await s.reject.execute(sernus, ORG, qrisId, { reason: 'qris_unreadable', note: 'The code is cut off' });
    expect(s.media.removed).toEqual([id(60)]);
    expect((await s.orgs.get(ORG))!.paymentMethods.map((m) => m.kind)).toEqual(['bank']);
    expect(s.orgs.audit.map((a) => [a.action, a.details])).toEqual([['provider.payment_method_rejected', { methodId: qrisId, kind: 'qris', reason: 'qris_unreadable' }]]);

    const bankId = waitingId(await s.addBank.execute(s.as('owner'), NEW));
    s.clock.advanceMinutes(1);
    await s.reject.execute(sernus, ORG, bankId, { reason: 'name_mismatch', note: null });

    // Every member sees them (they see the payment methods), newest first; never the full account number.
    for (const role of ['owner', 'admin', 'operator'] as const) {
      expect((await s.recent.execute(s.as(role))).map((r) => [r.kind, r.bank, r.accountNumberLast4, r.reason, r.note])).toEqual([
        ['bank', 'mandiri', '1111', 'name_mismatch', null],
        ['qris', null, null, 'qris_unreadable', 'The code is cut off'],
      ]);
    }

    // Gone from the list after 30 days, and deleted by housekeeping.
    s.clock.advanceMinutes(30 * 24 * 60);
    expect((await s.recent.execute(s.as('owner'))).map((r) => r.kind)).toEqual(['bank']);
    expect(await s.forget.execute()).toBe(1);
    expect(s.orgs.paymentRejections.map((r) => r.kind)).toEqual(['bank']);
  });

  it('a method approved, rejected or removed meanwhile: not waiting or not found; a decision on a stale copy loses', async () => {
    const s = setup();
    const methodId = waitingId(await s.addBank.execute(s.as('owner'), NEW));
    await s.approve.execute(sernus, ORG, methodId);
    await expect(s.approve.execute(sernus, ORG, methodId)).rejects.toMatchObject({ code: 'PAYMENT_METHOD_NOT_PENDING' });
    await expect(s.reject.execute(sernus, ORG, id(777), { reason: 'other', note: null })).rejects.toBeInstanceOf(NotFoundError);
    await expect(s.approve.execute(sernus, id(555), methodId)).rejects.toBeInstanceOf(NotFoundError);

    const other = waitingId(await s.addBank.execute(s.as('owner'), { ...NEW, accountNumber: '5550002222' }));
    const read = s.orgs.get.bind(s.orgs);
    s.orgs.get = async (orgId: string) => {
      const org = await read(orgId);
      s.orgs.update(ORG, { version: (await read(ORG))!.version + 1 });
      return org;
    };
    await expect(s.reject.execute(sernus, ORG, other, { reason: 'other', note: null })).rejects.toBeInstanceOf(ConflictError);
    s.orgs.get = read;
    expect(s.media.removed).toEqual([]);
    expect(s.orgs.paymentRejections).toEqual([]);
  });

  it('S01 Payment review: businesses with a method waiting, the longest waiting first, with how many', async () => {
    const s = setup();
    s.business(2, id(802));
    s.business(3, id(803));
    const as = (orgId: string, userId: string) => ({ userId, orgId, role: 'owner' as const, policy: policyFor({ userId, orgId, role: 'owner' }) });
    await s.addBank.execute(as(id(3), id(803)), NEW);
    await s.addBank.execute(s.as('owner'), NEW);
    await s.setQris.execute(s.as('owner'), { mediaId: id(60) });
    const tab = await s.list.execute('payment_review');
    expect(tab.map((p) => [p.id, p.pendingPaymentMethods])).toEqual([
      [id(3), 1],
      [ORG, 2],
    ]);
    expect((await s.list.execute('live')).find((p) => p.id === id(2))?.pendingPaymentMethods).toBe(0);
  });
});
