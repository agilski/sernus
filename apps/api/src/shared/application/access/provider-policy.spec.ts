import { describe, expect, it } from 'vitest';
import { ForbiddenError } from '../../domain/errors.js';
import { assertCan, policyFor, subjectOf, type MemberContext, type ProviderPolicy } from './provider-policy.js';

// The role capability table in docs/product.md → Provider role capabilities, one test per row.

const ORG = '0193b6f2-7c1e-7000-8000-0000000000a1';
const OTHER_ORG = '0193b6f2-7c1e-7000-8000-0000000000b2';
const ME = '0193b6f2-7c1e-7000-8000-000000000001';
const SOMEONE = '0193b6f2-7c1e-7000-8000-000000000002';

/** For sweeps across subjects, where the typed `can` refuses actions a subject doesn't have. */
const canAny = (policy: ProviderPolicy, action: string, record: object) => policy.can(action as never, record as never);

const member = (role: MemberContext['role'], userId = ME): MemberContext => ({ userId, orgId: ORG, role });
const operator = policyFor(member('operator'));
const admin = policyFor(member('admin'));
const owner = policyFor(member('owner'));

const booking = subjectOf('Booking', { orgId: ORG });
const myJob = subjectOf('Job', { orgId: ORG, assigneeId: ME });
const othersJob = subjectOf('Job', { orgId: ORG, assigneeId: SOMEONE });
const unassignedJob = subjectOf('Job', { orgId: ORG, assigneeId: null });
const invoice = subjectOf('Invoice', { orgId: ORG });
const quote = subjectOf('Quote', { orgId: ORG });
const transfer = subjectOf('Payment', { orgId: ORG, method: 'bank_transfer', operatorId: ME });
const qris = subjectOf('Payment', { orgId: ORG, method: 'qris', operatorId: null });
const myCash = subjectOf('Payment', { orgId: ORG, method: 'cash', operatorId: ME });
const othersCash = subjectOf('Payment', { orgId: ORG, method: 'cash', operatorId: SOMEONE });
const myChat = subjectOf('Conversation', { orgId: ORG, operatorIds: [SOMEONE, ME] });
const othersChat = subjectOf('Conversation', { orgId: ORG, operatorIds: [SOMEONE] });
const anOperator = subjectOf('TeamMember', { orgId: ORG, role: 'operator' });
const anAdmin = subjectOf('TeamMember', { orgId: ORG, role: 'admin' });
const anOwner = subjectOf('TeamMember', { orgId: ORG, role: 'owner' });
const statement = subjectOf('AdminFeeStatement', { orgId: ORG });
const settings = subjectOf('BusinessSettings', { orgId: ORG });
const paymentMethods = subjectOf('PaymentMethods', { orgId: ORG });
const details = subjectOf('BusinessDetails', { orgId: ORG });
const goLive = subjectOf('GoLive', { orgId: ORG });
const ownerIdDoc = subjectOf('OwnerId', { orgId: ORG });

describe('Provider role capabilities (docs/product.md)', () => {
  describe('Bookings', () => {
    it('booking inbox: admin and owner, not operator', () => {
      expect([operator, admin, owner].map((p) => p.can('read', booking))).toEqual([false, true, true]);
    });

    it('confirm, decline, assign an operator, cancel, answer a reschedule: admin and owner, not operator', () => {
      for (const action of ['confirm', 'decline', 'assign', 'cancel', 'reschedule'] as const) {
        expect([operator, admin, owner].map((p) => p.can(action, booking))).toEqual([false, true, true]);
      }
    });
  });

  describe('Jobs', () => {
    const work = ['read', 'start_trip', 'share_location', 'start', 'add_evidence', 'finish'] as const;

    it('an operator works their own assigned jobs only', () => {
      for (const action of work) {
        expect(operator.can(action, myJob)).toBe(true);
        expect(operator.can(action, othersJob)).toBe(false);
        expect(operator.can(action, unassignedJob)).toBe(false);
      }
    });

    it('an owner works a job only when assigned to themselves', () => {
      for (const action of work) {
        expect(owner.can(action, myJob)).toBe(true);
        expect(owner.can(action, othersJob)).toBe(false);
      }
    });

    it('an admin works no jobs, not even one naming them', () => {
      for (const action of work) expect(admin.can(action, myJob)).toBe(false);
    });

    it('a quote job uses the same rules: its person in charge (PIC) is the assignee', () => {
      expect(operator.can('finish', subjectOf('Job', { orgId: ORG, assigneeId: ME }))).toBe(true);
    });
  });

  describe('Invoice and payment', () => {
    it('edit and send the final invoice: admin and owner', () => {
      for (const action of ['update', 'send'] as const) {
        expect([operator, admin, owner].map((p) => p.can(action, invoice))).toEqual([false, true, true]);
      }
    });

    it('confirm or reject a bank transfer or QRIS payment: admin and owner', () => {
      for (const action of ['confirm', 'reject'] as const) {
        for (const payment of [transfer, qris]) {
          expect([operator, admin, owner].map((p) => p.can(action, payment))).toEqual([false, true, true]);
        }
      }
    });

    it('confirm cash: only the operator who did the job (an owner only if they did it); never an admin', () => {
      expect(operator.can('confirm', myCash)).toBe(true);
      expect(operator.can('confirm', othersCash)).toBe(false);
      expect(owner.can('confirm', myCash)).toBe(true);
      expect(owner.can('confirm', othersCash)).toBe(false);
      expect(admin.can('confirm', myCash)).toBe(false);
      expect(admin.can('confirm', othersCash)).toBe(false);
    });
  });

  describe('Service by Quote', () => {
    it('see requests; build, send, revise a quote; decline: admin and owner', () => {
      for (const action of ['read', 'create', 'send', 'revise', 'decline'] as const) {
        expect([operator, admin, owner].map((p) => p.can(action, quote))).toEqual([false, true, true]);
      }
    });

    it('upload refund proof and assign or change the PIC: admin and owner', () => {
      for (const action of ['upload_refund_proof', 'assign_pic'] as const) {
        expect([operator, admin, owner].map((p) => p.can(action, quote))).toEqual([false, true, true]);
      }
    });
  });

  describe('Chat', () => {
    it('an operator chats only in threads of their own jobs', () => {
      expect(operator.can('chat', myChat)).toBe(true);
      expect(operator.can('chat', othersChat)).toBe(false);
    });

    it('admin (as provider admin) and owner chat in every thread', () => {
      for (const policy of [admin, owner]) {
        expect(policy.can('chat', othersChat)).toBe(true);
      }
    });
  });

  describe('Team', () => {
    it('team page: admin and owner', () => {
      expect([operator, admin, owner].map((p) => p.can('read', anOperator))).toEqual([false, true, true]);
    });

    it('an admin invites and removes operators only, and changes no roles', () => {
      expect(admin.can('invite', anOperator)).toBe(true);
      expect(admin.can('remove', anOperator)).toBe(true);
      for (const target of [anAdmin, anOwner]) {
        expect(admin.can('invite', target)).toBe(false);
        expect(admin.can('remove', target)).toBe(false);
      }
      for (const target of [anOperator, anAdmin]) expect(admin.can('change_role', target)).toBe(false);
    });

    it('an owner invites, removes and changes the role of any member', () => {
      for (const target of [anOperator, anAdmin, anOwner]) {
        for (const action of ['invite', 'remove', 'change_role'] as const) expect(owner.can(action, target)).toBe(true);
      }
    });

    it('an operator manages nobody', () => {
      for (const action of ['invite', 'remove', 'change_role'] as const) expect(operator.can(action, anOperator)).toBe(false);
    });
  });

  describe('Admin fees', () => {
    it('see statements and upload transfer proof: admin and owner', () => {
      for (const action of ['read', 'upload_proof'] as const) {
        expect([operator, admin, owner].map((p) => p.can(action, statement))).toEqual([false, true, true]);
      }
    });
  });

  describe('Settings', () => {
    it('everyone can open the business profile; only admin and owner edit it', () => {
      expect([operator, admin, owner].map((p) => p.can('read', settings))).toEqual([true, true, true]);
      expect([operator, admin, owner].map((p) => p.can('update', settings))).toEqual([false, true, true]);
    });

    it('payment methods: everyone can see them; only the owner edits them (decided 2026-12-10)', () => {
      expect([operator, admin, owner].map((p) => p.can('read', paymentMethods))).toEqual([true, true, true]);
      expect([operator, admin, owner].map((p) => p.can('update', paymentMethods))).toEqual([false, false, true]);
    });

    it('setup checklist: admin and owner see it; only the owner submits for review (product.md → Provider onboarding)', () => {
      expect([operator, admin, owner].map((p) => p.can('read', goLive))).toEqual([false, true, true]);
      expect([operator, admin, owner].map((p) => p.can('submit', goLive))).toEqual([false, false, true]);
    });

    it('the Owner’s KTP: only the owner uploads it or sees whether it is there (setup step 5)', () => {
      for (const action of ['read', 'update'] as const) {
        expect([operator, admin, owner].map((p) => p.can(action, ownerIdDoc))).toEqual([false, false, true]);
      }
    });

    it('business details are view only for every role', () => {
      expect([operator, admin, owner].map((p) => p.can('read', details))).toEqual([true, true, true]);
      expect([operator, admin, owner].map((p) => p.can('update', details))).toEqual([false, false, false]);
    });
  });

  it('owner = admin ∪ operator: an owner can do anything either can', () => {
    const subjects = [booking, myJob, othersJob, invoice, quote, transfer, myCash, myChat, othersChat, anOperator, statement, settings];
    const actions = ['read', 'confirm', 'decline', 'assign', 'cancel', 'reschedule', 'start_trip', 'finish', 'update', 'send', 'chat', 'invite', 'remove'];
    for (const s of subjects) {
      for (const a of actions) {
        if (canAny(admin, a, s) || canAny(operator, a, s)) expect(canAny(owner, a, s), `${a} ${s.__caslSubjectType__}`).toBe(true);
      }
    }
  });
});

describe('org boundary', () => {
  it('no role can do anything to another provider’s records, even their own role’s work', () => {
    const foreign = [
      subjectOf('Booking', { orgId: OTHER_ORG }),
      subjectOf('Job', { orgId: OTHER_ORG, assigneeId: ME }),
      subjectOf('Payment', { orgId: OTHER_ORG, method: 'cash', operatorId: ME }),
      subjectOf('Conversation', { orgId: OTHER_ORG, operatorIds: [ME] }),
      subjectOf('TeamMember', { orgId: OTHER_ORG, role: 'operator' }),
      subjectOf('BusinessSettings', { orgId: OTHER_ORG }),
    ];
    for (const policy of [operator, admin, owner]) {
      for (const s of foreign) {
        for (const a of ['read', 'confirm', 'finish', 'chat', 'remove', 'update']) expect(canAny(policy, a, s)).toBe(false);
      }
    }
  });
});

describe('assertCan', () => {
  it('passes when allowed and throws 403 FORBIDDEN otherwise', () => {
    expect(() => assertCan(admin, 'confirm', booking)).not.toThrow();
    expect(() => assertCan(operator, 'confirm', booking)).toThrow(ForbiddenError);
  });
});
