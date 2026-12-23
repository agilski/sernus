import { describe, expect, it } from 'vitest';
import { AdminProviderFilter, ChangesRequest, RejectPaymentMethodRequest, RejectRequest, ReopenRequest, SuspendRequest } from './provider-review.js';
import { ProviderPaymentMethod, RejectedPaymentMethod, SETUP_STEPS, SetupChecklist } from './providers.js';

describe('Ask for changes', () => {
  it('flags at least one step, each once, with a note; the general note is optional', () => {
    const body = { steps: [{ step: 'owner_id', note: ' The KTP photo is blurry ' }] };
    expect(ChangesRequest.parse(body)).toEqual({ steps: [{ step: 'owner_id', note: 'The KTP photo is blurry' }], note: null });
    expect(ChangesRequest.safeParse({ steps: [] }).success).toBe(false);
    expect(ChangesRequest.safeParse({ steps: [{ step: 'owner_id', note: '' }] }).success).toBe(false);
    const twice = { steps: [{ step: 'photos', note: 'a' }, { step: 'photos', note: 'b' }] };
    expect(ChangesRequest.safeParse(twice).success).toBe(false);
    expect(ChangesRequest.safeParse({ steps: [{ step: 'payment', note: 'x'.repeat(501) }] }).success).toBe(false);
  });
});

describe('Reject', () => {
  it('takes one of the reasons; a note is needed for Other', () => {
    expect(RejectRequest.parse({ reason: 'fake_business' })).toEqual({ reason: 'fake_business', note: null });
    expect(RejectRequest.safeParse({ reason: 'other' }).success).toBe(false);
    expect(RejectRequest.parse({ reason: 'other', note: 'Sells weapons' })).toEqual({ reason: 'other', note: 'Sells weapons' });
    expect(RejectRequest.safeParse({ reason: 'spam' }).success).toBe(false);
  });
});

describe('Reopen', () => {
  it('needs a note to the Owner', () => {
    expect(ReopenRequest.safeParse({ note: '  ' }).success).toBe(false);
    expect(ReopenRequest.parse({ note: 'Upload your own KTP' })).toEqual({ note: 'Upload your own KTP' });
  });
});

describe('Admin provider list filter', () => {
  it('defaults to the ones waiting for review', () => {
    expect(AdminProviderFilter.parse({})).toEqual({ status: 'to_review' });
    expect(AdminProviderFilter.safeParse({ status: 'draft' }).success).toBe(false);
  });
});

describe('Setup checklist with Sernus feedback', () => {
  it('carries the latest decision the Owner has to act on', () => {
    const checklist = {
      steps: SETUP_STEPS.map((s) => ({ ...s, done: true })),
      requiredLeft: 0,
      canSubmit: true,
      review: { decision: 'changes_requested', reason: null, note: null, steps: [{ step: 'photos', note: 'Use a photo of your shop' }], at: '2026-12-11T03:00:00.000Z' },
    };
    expect(SetupChecklist.parse(checklist)).toEqual(checklist);
    expect(SetupChecklist.parse({ ...checklist, review: null }).review).toBeNull();
  });
});

describe('Suspend (roadmap 13.3)', () => {
  it('needs a trimmed reason of 1 to 500 characters', () => {
    expect(SuspendRequest.parse({ reason: '  Repeated no-shows ' })).toEqual({ reason: 'Repeated no-shows' });
    expect(SuspendRequest.safeParse({}).success).toBe(false);
    expect(SuspendRequest.safeParse({ reason: '   ' }).success).toBe(false);
    expect(SuspendRequest.safeParse({ reason: 'x'.repeat(501) }).success).toBe(false);
    expect(SuspendRequest.safeParse({ reason: 'ok', note: 'extra' }).success).toBe(false);
  });
});

describe('Payment method re-review (13.3)', () => {
  const id = '0193a1b2-0000-7000-8000-0000000000a1';

  it('a method says whether Sernus approved it or it still waits', () => {
    expect(ProviderPaymentMethod.parse({ id, kind: 'qris', mediaId: id, review: 'pending' }).review).toBe('pending');
    expect(ProviderPaymentMethod.safeParse({ id, kind: 'qris', mediaId: id, review: 'rejected' }).success).toBe(false);
  });

  it('a rejection takes a reason and an optional note (blank is none, at most 500 characters)', () => {
    expect(RejectPaymentMethodRequest.parse({ reason: 'name_mismatch' })).toEqual({ reason: 'name_mismatch', note: null });
    expect(RejectPaymentMethodRequest.parse({ reason: 'other', note: '  ' })).toEqual({ reason: 'other', note: null });
    expect(RejectPaymentMethodRequest.parse({ reason: 'qris_unreadable', note: ' Blurry ' })).toEqual({ reason: 'qris_unreadable', note: 'Blurry' });
    expect(RejectPaymentMethodRequest.safeParse({ reason: 'other', note: 'x'.repeat(501) }).success).toBe(false);
    expect(RejectPaymentMethodRequest.safeParse({ reason: 'spam' }).success).toBe(false);
    expect(RejectPaymentMethodRequest.safeParse({ reason: 'other', extra: 1 }).success).toBe(false);
  });

  it('a recently rejected method keeps only the bank and the last 4 digits', () => {
    const at = '2026-12-24T03:00:00.000Z';
    expect(RejectedPaymentMethod.parse({ id, kind: 'bank', bank: 'bca', accountNumberLast4: '7890', reason: 'wrong_details', note: null, at })).toMatchObject({ accountNumberLast4: '7890' });
    expect(RejectedPaymentMethod.safeParse({ id, kind: 'bank', bank: 'bca', accountNumber: '1234567890', reason: 'wrong_details', note: null, at }).success).toBe(false);
  });

  it('S01 has a tab for businesses with a method waiting', () => {
    expect(AdminProviderFilter.parse({ status: 'payment_review' })).toEqual({ status: 'payment_review' });
  });
});
