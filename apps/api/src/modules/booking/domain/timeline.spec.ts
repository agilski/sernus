import { describe, expect, it } from 'vitest';
import type { StatusChange } from './booking.js';
import { cancellationOf, timelineOf } from './timeline.js';

const at = (h: number) => new Date(Date.UTC(2026, 11, 18, h));
const row = (from: StatusChange['from'], to: StatusChange['to'], h: number, actor: Partial<StatusChange> = {}): StatusChange => ({
  id: `c-${to}-${h}`,
  from,
  to,
  actorKind: 'member',
  actorId: 'u-admin',
  actorRole: 'admin',
  reason: null,
  reasonCode: null,
  mediaId: null,
  at: at(h),
  ...actor,
});
const customer = { actorKind: 'customer' as const, actorId: 'u-cust', actorRole: null };

describe('Step N of 7 for a quote (C06, roadmap 15.9)', () => {
  it('seven steps from Requested; a quote request is step 1', () => {
    const t = timelineOf('quote_requested', [row(null, 'quote_requested', 1, customer)], 'quote');
    expect(t.step).toBe(1);
    expect(t.steps.map((s) => s.status)).toEqual(['quote_requested', 'quote_sent', 'deposit_due', 'booked', 'on_progress', 'finished', 'completed']);
    expect(t.steps[0]!.at).toEqual(at(1));
  });

  it('without a deposit the Deposit step stays empty and Booked is step 4', () => {
    const history = [row(null, 'quote_requested', 1, customer), row('quote_requested', 'quote_sent', 2), row('quote_sent', 'booked', 3, customer)];
    const t = timelineOf('booked', history, 'quote');
    expect(t.step).toBe(4);
    expect(t.steps[2]).toEqual({ status: 'deposit_due', at: null, actor: null });
    expect(t.steps[3]!.at).toEqual(at(3));
  });
});

describe('Step N of 6 and the timeline (roadmap 6.7)', () => {
  it('six steps; the ones reached have when and who, the rest are ahead', () => {
    const history = [row(null, 'pending', 1, customer), row('pending', 'booked', 2), row('booked', 'on_the_way', 3, { actorId: 'u-op', actorRole: 'operator' })];
    const t = timelineOf('on_the_way', history);
    expect(t.step).toBe(3);
    expect(t.steps.map((s) => s.status)).toEqual(['pending', 'booked', 'on_the_way', 'on_progress', 'finished', 'completed']);
    expect(t.steps[0]).toEqual({ status: 'pending', at: at(1), actor: { kind: 'customer', id: 'u-cust', role: null } });
    expect(t.steps[2]).toEqual({ status: 'on_the_way', at: at(3), actor: { kind: 'member', id: 'u-op', role: 'operator' } });
    expect(t.steps[3]).toEqual({ status: 'on_progress', at: null, actor: null });
    expect(t.cancellation).toBeNull();
  });

  it('a cancelled booking has no step; the steps it reached stay, with who cancelled and why', () => {
    const history = [row(null, 'pending', 1, customer), row('pending', 'booked', 2), row('booked', 'cancelled', 4, { ...customer, reasonCode: 'other', reason: 'Moving' })];
    const t = timelineOf('cancelled', history);
    expect(t.step).toBeNull();
    expect(t.steps[1]!.at).toEqual(at(2));
    expect(t.cancellation).toEqual({ kind: 'by_customer', at: at(4), actor: { kind: 'customer', id: 'u-cust', role: null }, reasonCode: 'other', reason: 'Moving', photoMediaId: null });
  });

  it('how it was cancelled: declined (from Pending by staff), by the provider, by the customer, or auto-cancelled', () => {
    expect(cancellationOf(row('pending', 'cancelled', 1, { reason: 'Full' }))!.kind).toBe('declined');
    expect(cancellationOf(row('booked', 'cancelled', 1, { reason: 'Sick' }))!.kind).toBe('by_provider');
    expect(cancellationOf(row('pending', 'cancelled', 1, customer))!.kind).toBe('by_customer');
    expect(cancellationOf(row('pending', 'cancelled', 1, { actorKind: 'system', actorId: null, actorRole: null }))).toMatchObject({ kind: 'auto_cancelled', actor: { kind: 'system', id: null, role: null } });
    expect(cancellationOf(row('pending', 'booked', 1))).toBeNull();
  });

  it('a step reached twice keeps the latest; Pending is step 1, Completed step 6', () => {
    expect(timelineOf('pending', [row(null, 'pending', 1, customer)]).step).toBe(1);
    expect(timelineOf('completed', []).step).toBe(6);
    const twice = timelineOf('booked', [row('pending', 'booked', 2), row('pending', 'booked', 5, { actorId: 'u-owner', actorRole: 'owner' })]);
    expect(twice.steps[1]).toMatchObject({ at: at(5), actor: { id: 'u-owner' } });
  });
});

describe('no-show cancellations (8.3)', () => {
  const row = (o: Partial<StatusChange>): StatusChange => ({ id: 'h1', from: 'on_the_way', to: 'cancelled', actorKind: 'member', actorId: 'u1', actorRole: 'operator', reason: null, reasonCode: null, mediaId: null, at: new Date('2026-12-20T04:00:00Z'), ...o });

  it('each no-show is a cancellation of its own kind, with no customer reason code', () => {
    expect(cancellationOf(row({ reasonCode: 'customer_not_there', mediaId: 'm1' }))).toMatchObject({ kind: 'customer_not_there', reasonCode: null, photoMediaId: 'm1' });
    expect(cancellationOf(row({ from: 'booked', actorKind: 'customer', actorRole: null, reasonCode: 'technician_didnt_come' }))).toMatchObject({ kind: 'technician_didnt_come', reasonCode: null });
    expect(cancellationOf(row({ from: 'booked', actorKind: 'customer', actorRole: null, reasonCode: 'changed_plans' }))).toMatchObject({ kind: 'by_customer', reasonCode: 'changed_plans', photoMediaId: null });
  });

  it('cancelled because Sernus suspended the business (13.3) is its own kind, not an auto-cancel', () => {
    expect(cancellationOf(row({ from: 'pending', actorKind: 'system', actorId: null, actorRole: null, reasonCode: 'provider_suspended' }))).toMatchObject({ kind: 'provider_suspended', reasonCode: null });
  });
});
