import { describe, expect, it } from 'vitest';
import type { ProviderOrgStatus, SetupStepKey } from '@sernus/contracts';
import { ConflictError } from '../../../shared/domain/errors.js';
import { ProviderOrg } from './provider-org.js';
import { setupChecklist } from './setup-checklist.js';

const now = new Date('2026-12-11T03:00:00Z');
const orgId = '0193a1b2-0000-7000-8000-0000000000a1';
const memberId = '0193a1b2-0000-7000-8000-0000000000b1';
const userId = '0193a1b2-0000-7000-8000-0000000000c1';

describe('ProviderOrg.start', () => {
  it('is a nameless draft with its starter as Owner', () => {
    const { org, owner } = ProviderOrg.start({ orgId, memberId, userId, now });
    expect(org).toMatchObject({ id: orgId, name: null, status: 'draft', categoryId: null, createdAt: now });
    expect(owner).toMatchObject({ id: memberId, orgId, userId, role: 'owner', joinedAt: now, removedAt: null });
  });
});

const facts = (done: SetupStepKey[]): Record<SetupStepKey, boolean> => ({
  business_basics: false,
  location: false,
  services: false,
  payment: false,
  owner_id: false,
  working_hours: false,
  photos: false,
  online_links: false,
  team: false,
  ...Object.fromEntries(done.map((key) => [key, true])),
});

describe('setupChecklist', () => {
  it('lists the 9 steps; nothing done on a new draft', () => {
    const checklist = setupChecklist(facts([]), 'draft');
    expect(checklist.steps.map((s) => s.done)).toEqual(Array(9).fill(false));
    expect(checklist).toMatchObject({ requiredLeft: 5, canSubmit: false });
  });

  it('can submit once steps 1 to 5 are done, whatever 6 to 9 are (OB-02, OB-11)', () => {
    const required: SetupStepKey[] = ['business_basics', 'location', 'services', 'payment', 'owner_id'];
    expect(setupChecklist(facts(required), 'draft')).toMatchObject({ requiredLeft: 0, canSubmit: true });
    expect(setupChecklist(facts(required.slice(1)), 'draft')).toMatchObject({ requiredLeft: 1, canSubmit: false });
    expect(setupChecklist(facts(['working_hours', 'photos', 'online_links', 'team']), 'draft')).toMatchObject({ requiredLeft: 5, canSubmit: false });
  });

  it('submits only from draft or after Sernus asked for changes', () => {
    const all = facts(['business_basics', 'location', 'services', 'payment', 'owner_id']);
    expect(setupChecklist(all, 'changes_requested').canSubmit).toBe(true);
    for (const status of ['in_review', 'rejected', 'live', 'suspended'] as const) {
      expect(setupChecklist(all, status).canSubmit).toBe(false);
    }
  });
});

// ─── Setup steps (roadmap 3.3) ───────────────────────────────────────────────

const later = new Date('2026-12-12T03:00:00Z');
const ac = { id: '0193a1b2-0000-7000-8000-0000000000d1', slug: 'ac' };
const other = { id: '0193a1b2-0000-7000-8000-0000000000d2', slug: 'other' };
const media = (n: number) => `0193a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const draft = () => ProviderOrg.start({ orgId, memberId, userId, now }).org;
const withStatus = (status: ProviderOrgStatus, approvedAt: Date | null = null) =>
  ProviderOrg.restore({ ...draft().snapshot(), status, approvedAt });
const basics = { name: 'AC Teknik Jaya', details: null, yearsExperience: 8, suggestedCategory: null, specialties: [] as string[] };
const bank = (accountNumber = '1234567890') => ({ bank: 'bca' as const, accountNumber, accountHolder: 'Budi' });

describe('A new business', () => {
  it('starts with Mon–Sat 08:00–17:00 in Jakarta time, not yet saved by the Owner', () => {
    const org = draft();
    expect(org.workingHours).toEqual([1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: '08:00', closes: '17:00' })));
    expect(org.workingHoursSavedAt).toBeNull();
    expect(org.timeZone).toBe('Asia/Jakarta');
  });

  it('has no setup step done', () => {
    expect(draft().setupFacts()).toEqual({
      business_basics: false,
      location: false,
      payment: false,
      owner_id: false,
      photos: false,
      working_hours: false,
      online_links: false,
    });
  });
});

describe('Step 1: business basics', () => {
  it('saves the name, details, experience and category', () => {
    const org = draft();
    org.updateBasics({ ...basics, category: ac });
    expect(org).toMatchObject({ name: 'AC Teknik Jaya', yearsExperience: 8, categoryId: ac.id, suggestedCategory: null });
    expect(org.setupFacts().business_basics).toBe(true);
  });

  it('saves the specialties, and a new list replaces the old one', () => {
    const org = draft();
    org.updateBasics({ ...basics, category: ac, specialties: ['AC servicing', 'Install'] });
    expect(org.specialties).toEqual(['AC servicing', 'Install']);
    org.updateBasics({ ...basics, category: ac, specialties: [] });
    expect(org.specialties).toEqual([]);
  });

  it('Other needs a suggestion; another category drops it (OB-05)', () => {
    const org = draft();
    expect(() => org.updateBasics({ ...basics, category: other })).toThrow(expect.objectContaining({ code: 'CATEGORY_SUGGESTION_REQUIRED' }));
    org.updateBasics({ ...basics, category: other, suggestedCategory: 'Pool cleaning' });
    expect(org.suggestedCategory).toBe('Pool cleaning');
    org.updateBasics({ ...basics, category: ac, suggestedCategory: 'Pool cleaning' });
    expect(org.suggestedCategory).toBeNull();
  });

  it('a hidden category can\'t be picked; a business already in it keeps it (13.3)', () => {
    const spa = { id: '0193a1b2-0000-7000-8000-0000000000d3', slug: 'spa', hidden: true };
    const org = draft();
    expect(() => org.updateBasics({ ...basics, category: spa })).toThrow(expect.objectContaining({ code: 'CATEGORY_HIDDEN' }));
    const inSpa = ProviderOrg.restore({ ...draft().snapshot(), categoryId: spa.id });
    inSpa.updateBasics({ ...basics, name: 'Spa Sehat', category: spa });
    expect([inSpa.name, inSpa.categoryId]).toEqual(['Spa Sehat', spa.id]);
  });

  it('the category is locked once Sernus approved; the rest stays editable', () => {
    const live = ProviderOrg.restore({ ...withStatus('live', later).snapshot(), categoryId: ac.id });
    expect(live.categoryLocked).toBe(true);
    expect(() => live.updateBasics({ ...basics, category: other, suggestedCategory: 'Pool' })).toThrow(expect.objectContaining({ code: 'CATEGORY_LOCKED' }));
    live.updateBasics({ ...basics, name: 'AC Teknik Jaya Bekasi', category: ac });
    expect(live.name).toBe('AC Teknik Jaya Bekasi');
  });

  it('nothing changes while in review or after a rejection', () => {
    for (const status of ['in_review', 'rejected'] as const) {
      const org = withStatus(status);
      expect(() => org.updateBasics({ ...basics, category: ac })).toThrow(expect.objectContaining({ code: 'BUSINESS_LOCKED' }));
      expect(() => org.setLinks({ website: null, instagram: null, facebook: null, googleMaps: null })).toThrow(expect.objectContaining({ code: 'BUSINESS_LOCKED' }));
      expect(() => org.addBankAccount(media(1), bank())).toThrow(expect.objectContaining({ code: 'BUSINESS_LOCKED' }));
    }
  });
});

describe('Step 2: location and areas', () => {
  it('is done with a point and at least one area', () => {
    const org = draft();
    org.setLocation({ address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.98, areaIds: [media(9)] });
    expect(org.location).toEqual({ address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.98 });
    expect(org.areaIds).toEqual([media(9)]);
    expect(org.setupFacts().location).toBe(true);
  });
});

describe('Step 4: payment methods', () => {
  it('the first bank account is the main one; later ones are backups', () => {
    const org = draft();
    org.addBankAccount(media(1), bank());
    org.addBankAccount(media(2), bank('9876543210'));
    expect(org.paymentMethods.map((m) => m.kind === 'bank' && m.isMain)).toEqual([true, false]);
    expect(org.setupFacts().payment).toBe(true);
  });

  it('refuses the same account twice and more than 5 accounts', () => {
    const org = draft();
    org.addBankAccount(media(1), bank());
    expect(() => org.addBankAccount(media(2), bank())).toThrow(expect.objectContaining({ code: 'BANK_ACCOUNT_EXISTS' }));
    for (let i = 2; i <= 5; i++) org.addBankAccount(media(i), bank(`10000000${i}0`));
    expect(() => org.addBankAccount(media(6), bank('1000000060'))).toThrow(expect.objectContaining({ code: 'TOO_MANY_BANK_ACCOUNTS' }));
  });

  it('QRIS alone counts; a new QRIS replaces the old one and hands back its file', () => {
    const org = draft();
    expect(org.setQris(media(1), media(50))).toBeNull();
    expect(org.setupFacts().payment).toBe(true);
    expect(org.setQris(media(2), media(51))).toBe(media(50));
    expect(org.paymentMethods).toEqual([{ id: media(1), kind: 'qris', mediaId: media(51), review: 'approved' }]);
  });

  it('the main account goes only after another is made main', () => {
    const org = draft();
    org.addBankAccount(media(1), bank());
    org.addBankAccount(media(2), bank('9876543210'));
    expect(() => org.removePaymentMethod(media(1))).toThrow(expect.objectContaining({ code: 'MAIN_ACCOUNT_REMOVAL' }));
    org.makeMainAccount(media(2));
    org.removePaymentMethod(media(1));
    expect(org.paymentMethods).toEqual([expect.objectContaining({ id: media(2), isMain: true })]);
  });

  it('during setup the last method can go; once live it stays', () => {
    const setup = draft();
    setup.addBankAccount(media(1), bank());
    setup.removePaymentMethod(media(1));
    expect(setup.setupFacts().payment).toBe(false);

    const live = withStatus('live', later);
    live.addBankAccount(media(1), bank());
    live.approvePaymentMethod(media(1), { by: userId, now: later });
    expect(() => live.removePaymentMethod(media(1))).toThrow(expect.objectContaining({ code: 'LAST_PAYMENT_METHOD' }));
  });

  it('removing QRIS hands back its file; an unknown id is not found', () => {
    const org = draft();
    org.addBankAccount(media(1), bank());
    org.setQris(media(2), media(50));
    expect(org.removePaymentMethod(media(2))).toBe(media(50));
    expect(() => org.removePaymentMethod(media(3))).toThrow(expect.objectContaining({ name: 'NotFoundError' }));
    expect(() => org.makeMainAccount(media(3))).toThrow(expect.objectContaining({ name: 'NotFoundError' }));
  });
});

describe('Payment method re-review (13.3, GAP-23)', () => {
  const sernus = { by: '0193a1b2-0000-7000-8000-0000000000ee', now: later };
  /** Live, with an approved main account (and a QRIS when asked). */
  const liveWith = (qris = false) => {
    const org = draft();
    org.addBankAccount(media(1), bank());
    if (qris) org.setQris(media(2), media(50));
    return ProviderOrg.restore({ ...org.snapshot(), status: 'live', approvedAt: now });
  };
  const methods = (org: ProviderOrg) => org.paymentMethods.map((m) => [m.id, m.review, m.kind === 'bank' ? m.isMain : null]);

  it('what is there before going live counts as approved', () => {
    expect(methods(liveWith(true))).toEqual([
      [media(1), 'approved', true],
      [media(2), 'approved', null],
    ]);
  });

  it('a bank account added once live waits for Sernus and is never main meanwhile; the old main stays', () => {
    const org = liveWith();
    org.addBankAccount(media(3), bank('9876543210'));
    expect(methods(org)).toEqual([
      [media(1), 'approved', true],
      [media(3), 'pending', false],
    ]);
    expect(() => org.makeMainAccount(media(3))).toThrow(expect.objectContaining({ code: 'PAYMENT_METHOD_PENDING' }));
    org.approvePaymentMethod(media(3), sernus);
    expect(methods(org)).toEqual([
      [media(1), 'approved', true],
      [media(3), 'approved', false],
    ]);
    expect(org.pullEvents()).toEqual([expect.objectContaining({ type: 'PaymentMethodApproved', payload: { orgId, methodId: media(3), kind: 'bank', by: sernus.by } })]);
    org.makeMainAccount(media(3));
  });

  it('suspended counts as live: new methods still wait', () => {
    const org = ProviderOrg.restore({ ...liveWith().snapshot(), status: 'suspended' });
    org.addBankAccount(media(3), bank('9876543210'));
    expect(org.paymentMethods[1]).toMatchObject({ review: 'pending' });
  });

  it('a new QRIS once live: the old one goes at once (its file handed back) and the new one waits', () => {
    const org = liveWith(true);
    expect(org.setQris(media(4), media(51))).toBe(media(50));
    expect(methods(org)).toEqual([
      [media(1), 'approved', true],
      [media(4), 'pending', null],
    ]);
    // Another new one replaces the waiting one.
    expect(org.setQris(media(5), media(52))).toBe(media(51));
    expect(org.paymentMethods.map((m) => m.id)).toEqual([media(1), media(5)]);
  });

  it('a QRIS that is the only approved method can’t be swapped out: nothing would be left to pay into', () => {
    const only = draft();
    only.setQris(media(2), media(50));
    const org = ProviderOrg.restore({ ...only.snapshot(), status: 'live', approvedAt: now });
    expect(() => org.setQris(media(4), media(51))).toThrow(expect.objectContaining({ code: 'LAST_PAYMENT_METHOD' }));
    expect(org.paymentMethods).toEqual([{ id: media(2), kind: 'qris', mediaId: media(50), review: 'approved' }]);
  });

  it('the last approved method stays even with others waiting; a waiting one can always go', () => {
    const org = liveWith();
    org.addBankAccount(media(3), bank('9876543210'));
    expect(() => org.removePaymentMethod(media(1))).toThrow(expect.objectContaining({ code: 'LAST_PAYMENT_METHOD' }));
    org.removePaymentMethod(media(3));
    expect(org.paymentMethods.map((m) => m.id)).toEqual([media(1)]);
  });

  it('the main account can go when only a QRIS and waiting accounts are left; the next approved account becomes main', () => {
    const org = liveWith(true);
    org.addBankAccount(media(3), bank('9876543210'));
    org.removePaymentMethod(media(1));
    expect(methods(org)).toEqual([
      [media(2), 'approved', null],
      [media(3), 'pending', false],
    ]);
    org.approvePaymentMethod(media(3), sernus);
    expect(methods(org)).toEqual([
      [media(2), 'approved', null],
      [media(3), 'approved', true],
    ]);
  });

  it('rejecting removes it, keeps what Sernus said for the Owner, and hands back a QRIS file', () => {
    const org = liveWith(true);
    org.addBankAccount(media(3), bank('9876543210'));
    org.rejectPaymentMethod(media(3), { rejectionId: media(90), reason: 'name_mismatch', note: 'Holder is someone else' }, sernus);
    expect(org.paymentMethods.map((m) => m.id)).toEqual([media(1), media(2)]);
    expect(org.pullPaymentRejections()).toEqual([
      { id: media(90), orgId, kind: 'bank', bank: 'bca', accountNumberLast4: '3210', reason: 'name_mismatch', note: 'Holder is someone else', adminId: sernus.by, at: later },
    ]);
    expect(org.pullPaymentRejections()).toEqual([]);
    expect(org.pullEvents()).toEqual([
      expect.objectContaining({ type: 'PaymentMethodRejected', payload: { orgId, methodId: media(3), kind: 'bank', reason: 'name_mismatch', hasNote: true, by: sernus.by } }),
    ]);

    org.setQris(media(4), media(51));
    expect(org.rejectPaymentMethod(media(4), { rejectionId: media(91), reason: 'qris_unreadable', note: null }, sernus)).toBe(media(51));
    expect(org.pullPaymentRejections()).toEqual([expect.objectContaining({ kind: 'qris', bank: null, accountNumberLast4: null, note: null })]);
  });

  it('only a waiting method can be approved or rejected', () => {
    const org = liveWith();
    expect(() => org.approvePaymentMethod(media(1), sernus)).toThrow(expect.objectContaining({ code: 'PAYMENT_METHOD_NOT_PENDING' }));
    expect(() => org.rejectPaymentMethod(media(1), { rejectionId: media(90), reason: 'other', note: null }, sernus)).toThrow(
      expect.objectContaining({ code: 'PAYMENT_METHOD_NOT_PENDING' }),
    );
    expect(() => org.approvePaymentMethod(media(9), sernus)).toThrow(expect.objectContaining({ name: 'NotFoundError' }));
    expect(org.paymentMethods).toHaveLength(1);
  });
});

describe('Step 5: Owner ID', () => {
  it('a new KTP replaces the old one and hands back its file', () => {
    const org = draft();
    expect(org.setOwnerId(media(60), now)).toBeNull();
    expect(org.setupFacts().owner_id).toBe(true);
    expect(org.setOwnerId(media(61), later)).toBe(media(60));
    expect(org.ownerId).toEqual({ mediaId: media(61), uploadedAt: later });
  });

  it('is only taken before approval', () => {
    for (const status of ['live', 'suspended'] as const) {
      expect(() => withStatus(status, later).setOwnerId(media(60), now)).toThrow(expect.objectContaining({ code: 'OWNER_ID_LOCKED' }));
    }
    expect(withStatus('changes_requested').setOwnerId(media(60), now)).toBeNull();
  });
});

describe('Step 6: photos', () => {
  it('hands back the photos no longer used, and what is new to attach', () => {
    const org = draft();
    const first = org.setPhotos({ profileMediaId: media(2), galleryMediaIds: [media(3), media(4)] });
    expect(first).toEqual({ added: [media(2), media(3), media(4)], removed: [] });
    const second = org.setPhotos({ profileMediaId: null, galleryMediaIds: [media(4), media(5)] });
    expect(second).toEqual({ added: [media(5)], removed: [media(2), media(3)] });
  });

  it('is done with a profile photo and at least one gallery photo (no cover photo)', () => {
    const org = draft();
    org.setPhotos({ profileMediaId: media(2), galleryMediaIds: [] });
    expect(org.setupFacts().photos).toBe(false);
    org.setPhotos({ profileMediaId: null, galleryMediaIds: [media(3)] });
    expect(org.setupFacts().photos).toBe(false);
    org.setPhotos({ profileMediaId: media(2), galleryMediaIds: [media(3)] });
    expect(org.setupFacts().photos).toBe(true);
  });
});

describe('Step 7: working hours', () => {
  it('saves the open days in weekday order and counts as done', () => {
    const org = draft();
    org.setWorkingHours([{ weekday: 7, opens: '10:00', closes: '14:00' }, { weekday: 1, opens: '08:00', closes: '17:00' }], later);
    expect(org.workingHours.map((d) => d.weekday)).toEqual([1, 7]);
    expect(org.workingHoursSavedAt).toEqual(later);
    expect(org.setupFacts().working_hours).toBe(true);
  });
});

describe('Step 8: online links', () => {
  it('is done once at least one link is shown', () => {
    const org = draft();
    org.setLinks({ website: { value: 'https://a.id', on: false }, instagram: null, facebook: null, googleMaps: null });
    expect(org.setupFacts().online_links).toBe(false);
    org.setLinks({ website: { value: 'https://a.id', on: true }, instagram: null, facebook: null, googleMaps: null });
    expect(org.setupFacts().online_links).toBe(true);
  });
});

// ─── Submit for review and Sernus decision (roadmap 3.5) ─────────────────────

const adminId = '0193a1b2-0000-7000-8000-0000000000e1';
const ready = facts(['business_basics', 'location', 'services', 'payment', 'owner_id']);
const inReview = () => {
  const org = draft();
  org.submit(ready, { by: userId, now });
  org.pullEvents();
  return org;
};
const changes = { steps: [{ step: 'photos' as const, note: 'Use a photo of your shop' }], note: null };

describe('Submit for review', () => {
  it('a ready draft goes in review, with when and an event (OB-06)', () => {
    const org = draft();
    org.submit(ready, { by: userId, now });
    expect(org).toMatchObject({ status: 'in_review', submittedAt: now });
    expect(org.pullEvents()).toEqual([{ type: 'ProviderSubmitted', occurredAt: now, payload: { orgId, by: userId, resubmitted: false } }]);
    expect(() => org.updateBasics({ ...basics, category: ac })).toThrow(expect.objectContaining({ code: 'BUSINESS_LOCKED' }));
  });

  it('needs steps 1 to 5 done', () => {
    const notReady = facts(['business_basics', 'location', 'services', 'payment', 'photos', 'team']);
    expect(() => draft().submit(notReady, { by: userId, now })).toThrow(expect.objectContaining({ code: 'SETUP_INCOMPLETE' }));
  });

  it('only from draft or after Sernus asked for changes', () => {
    const asked = inReview();
    asked.requestChanges(changes, { by: adminId, now });
    asked.submit(ready, { by: userId, now: later });
    expect(asked).toMatchObject({ status: 'in_review', submittedAt: later });
    expect(asked.pullEvents().at(-1)?.payload).toMatchObject({ resubmitted: true });
    for (const status of ['in_review', 'rejected', 'live', 'suspended'] as const) {
      expect(() => withStatus(status).submit(ready, { by: userId, now })).toThrow(expect.objectContaining({ code: 'SUBMIT_NOT_ALLOWED' }));
    }
  });
});

describe('Sernus decides', () => {
  it('approve: live from now, the category locks (OB-07)', () => {
    const org = inReview();
    org.approve({ by: adminId, now: later });
    expect(org).toMatchObject({ status: 'live', approvedAt: later, isLive: true, categoryLocked: true });
    expect(org.pullEvents()).toEqual([{ type: 'ProviderApproved', occurredAt: later, payload: { orgId, by: adminId } }]);
  });

  it('ask for changes: editable again, with the flagged steps (OB-08)', () => {
    const org = inReview();
    org.requestChanges({ ...changes, note: 'Almost there' }, { by: adminId, now: later });
    expect(org).toMatchObject({ status: 'changes_requested', isEditable: true });
    expect(org.pullEvents()).toEqual([
      { type: 'ProviderChangesRequested', occurredAt: later, payload: { orgId, by: adminId, steps: ['photos'] } },
    ]);
  });

  it('reject: stays locked and hidden, can’t submit again (OB-09)', () => {
    const org = inReview();
    org.reject({ reason: 'fake_business', note: null }, { by: adminId, now: later });
    expect(org).toMatchObject({ status: 'rejected', isEditable: false, isLive: false });
    expect(org.pullEvents()).toEqual([
      { type: 'ProviderRejected', occurredAt: later, payload: { orgId, by: adminId, reason: 'fake_business' } },
    ]);
    expect(() => org.submit(ready, { by: userId, now: later })).toThrow(expect.objectContaining({ code: 'SUBMIT_NOT_ALLOWED' }));
  });

  it('decides only while in review', () => {
    for (const status of ['draft', 'changes_requested', 'rejected', 'live', 'suspended'] as const) {
      const org = withStatus(status);
      expect(() => org.approve({ by: adminId, now })).toThrow(expect.objectContaining({ code: 'NOT_IN_REVIEW' }));
      expect(() => org.requestChanges(changes, { by: adminId, now })).toThrow(expect.objectContaining({ code: 'NOT_IN_REVIEW' }));
      expect(() => org.reject({ reason: 'other', note: 'x' }, { by: adminId, now })).toThrow(expect.objectContaining({ code: 'NOT_IN_REVIEW' }));
    }
  });

  it('support reopens a rejected business: changes requested, with a note', () => {
    const org = withStatus('rejected');
    org.reopen('Upload your own KTP', { by: adminId, now });
    expect(org.status).toBe('changes_requested');
    expect(org.pullEvents()).toEqual([{ type: 'ProviderReopened', occurredAt: now, payload: { orgId, by: adminId } }]);
    expect(org.pullReviewRecords()).toMatchObject([{ action: 'reopened', note: 'Upload your own KTP' }]);
    expect(() => withStatus('in_review').reopen('x', { by: adminId, now })).toThrow(expect.objectContaining({ code: 'NOT_REJECTED' }));
  });
});

describe('Suspension (roadmap 13.3)', () => {
  const live = () => ProviderOrg.restore({ ...withStatus('live', now).snapshot(), categoryId: ac.id });

  it('suspend: hidden from customers, the team keeps working, the reason kept for the banner (SA-02)', () => {
    const org = live();
    org.suspend({ reason: 'Customers paid outside Sernus' }, { by: adminId, now: later });
    expect(org).toMatchObject({ status: 'suspended', isPublic: false, isLive: true, acceptsBookings: false, suspension: { reason: 'Customers paid outside Sernus', at: later } });
    expect(org.pullEvents()).toEqual([{ type: 'ProviderSuspended', occurredAt: later, payload: { orgId, by: adminId } }]);
    expect(org.pullReviewRecords()).toMatchObject([{ action: 'suspended', actorId: adminId, note: 'Customers paid outside Sernus' }]);
  });

  it('reinstate: live again, the reason cleared (SA-04)', () => {
    const org = live();
    org.suspend({ reason: 'Fake reviews' }, { by: adminId, now });
    org.pullEvents();
    org.pullReviewRecords();
    org.reinstate({ by: adminId, now: later });
    expect(org).toMatchObject({ status: 'live', isPublic: true, suspension: null });
    expect(org.pullEvents()).toEqual([{ type: 'ProviderReinstated', occurredAt: later, payload: { orgId, by: adminId } }]);
    expect(org.pullReviewRecords()).toMatchObject([{ action: 'reinstated', actorId: adminId, note: null }]);
  });

  it('only a live business can be suspended, and only a suspended one reinstated', () => {
    for (const status of ['draft', 'in_review', 'changes_requested', 'rejected', 'suspended'] as const) {
      expect(() => withStatus(status).suspend({ reason: 'x' }, { by: adminId, now })).toThrow(expect.objectContaining({ code: 'NOT_LIVE' }));
    }
    for (const status of ['draft', 'in_review', 'changes_requested', 'rejected', 'live'] as const) {
      expect(() => withStatus(status).reinstate({ by: adminId, now })).toThrow(expect.objectContaining({ code: 'NOT_SUSPENDED' }));
    }
  });
});

describe('The KTP after approval', () => {
  const approvedWithKtp = () => ProviderOrg.restore({ ...withStatus('live', now).snapshot(), ownerId: { mediaId: media(9), uploadedAt: now } });
  const days = (n: number) => new Date(now.getTime() + n * 24 * 60 * 60 * 1000);

  it('is deleted 30 days after approval, not before', () => {
    const org = approvedWithKtp();
    expect(org.forgetOwnerId(days(30 - 0.001))).toBeNull();
    expect(org.ownerId).not.toBeNull();
    expect(org.forgetOwnerId(days(30))).toBe(media(9));
    expect(org.ownerId).toBeNull();
    expect(org.forgetOwnerId(days(31))).toBeNull();
  });

  it('stays while the business isn’t approved', () => {
    const org = ProviderOrg.restore({ ...withStatus('in_review').snapshot(), ownerId: { mediaId: media(9), uploadedAt: now } });
    expect(org.forgetOwnerId(days(365))).toBeNull();
  });
});

describe('What customers see (roadmap 4.1)', () => {
  it('only a live business is public; suspended, draft and in-review ones are hidden', () => {
    const statuses: ProviderOrgStatus[] = ['draft', 'in_review', 'changes_requested', 'rejected', 'live', 'suspended'];
    expect(statuses.filter((status) => withStatus(status).isPublic)).toEqual(['live']);
  });

  it('shows only the links the provider turned on', () => {
    const org = ProviderOrg.restore({
      ...withStatus('live').snapshot(),
      links: { website: { value: 'https://cool.id', on: true }, instagram: { value: 'coolac', on: false }, facebook: null, googleMaps: { value: 'https://maps.app.goo.gl/x', on: true } },
    });
    expect(org.publicLinks()).toEqual({ website: 'https://cool.id', instagram: null, facebook: null, googleMaps: 'https://maps.app.goo.gl/x' });
  });
});

describe('"Other" suggestions (roadmap 13.3)', () => {
  const pool = { id: '0193a1b2-0000-7000-8000-0000000000d4', slug: 'pool_cleaning', hidden: false };
  const inOther = () => {
    const org = ProviderOrg.restore({ ...withStatus('live', now).snapshot(), categoryId: other.id, suggestedCategory: 'Pool cleaning' });
    org.pullEvents();
    return org;
  };

  it('merge moves the business out of Other (even once approved) and tells the team', () => {
    const org = inOther();
    org.mergeSuggestion({ seen: 'Pool cleaning', category: pool }, { by: adminId, now: later });
    expect(org).toMatchObject({ categoryId: pool.id, suggestedCategory: null, suggestionDeclined: null });
    expect(org.pullEvents()).toEqual([{ type: 'CategorySuggestionMerged', occurredAt: later, payload: { orgId, categoryId: pool.id, by: adminId } }]);
  });

  it('decline keeps it in Other, remembers why, and a new suggestion clears that', () => {
    const org = ProviderOrg.restore({ ...draft().snapshot(), categoryId: other.id, suggestedCategory: 'Pool cleaning' });
    org.declineSuggestion({ seen: 'Pool cleaning', reason: 'not_offered' }, { by: adminId, now: later });
    expect(org).toMatchObject({ categoryId: other.id, suggestedCategory: null, suggestionDeclined: { reason: 'not_offered', at: later } });
    expect(org.pullEvents()).toEqual([{ type: 'CategorySuggestionDeclined', occurredAt: later, payload: { orgId, reason: 'not_offered', by: adminId } }]);
    org.updateBasics({ ...basics, category: other, suggestedCategory: 'Pond cleaning' });
    expect(org).toMatchObject({ suggestedCategory: 'Pond cleaning', suggestionDeclined: null });
  });

  it('refused with no suggestion, a changed one (409), Other or a hidden category as the target', () => {
    expect(() => withStatus('live').declineSuggestion({ seen: 'Pool', reason: 'other' }, { by: adminId, now })).toThrow(expect.objectContaining({ code: 'NO_CATEGORY_SUGGESTION' }));
    expect(() => inOther().mergeSuggestion({ seen: 'Pool', category: pool }, { by: adminId, now })).toThrow(ConflictError);
    expect(() => inOther().declineSuggestion({ seen: 'Pool', reason: 'other' }, { by: adminId, now })).toThrow(ConflictError);
    expect(() => inOther().mergeSuggestion({ seen: 'Pool cleaning', category: { ...other, hidden: false } }, { by: adminId, now })).toThrow(
      expect.objectContaining({ code: 'CATEGORY_SUGGESTION_TARGET' }),
    );
    expect(() => inOther().mergeSuggestion({ seen: 'Pool cleaning', category: { ...pool, hidden: true } }, { by: adminId, now })).toThrow(
      expect.objectContaining({ code: 'CATEGORY_HIDDEN' }),
    );
  });
});
