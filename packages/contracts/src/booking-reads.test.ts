import { describe, expect, it } from 'vitest';
import {
  CustomerBookingCard,
  CustomerBookingCounts,
  CustomerBookingDetail,
  CustomerBookingPage,
  CustomerBookingsQuery,
  OperatorJobCard,
  OperatorJobsQuery,
  ProviderBookingCard,
  ProviderBookingDetail,
  ProviderBookingPage,
  ProviderBookingsQuery,
  ProviderInboxTab,
  TimelineStep,
} from './booking-reads.js';
import { BookedService } from './booking.js';

const id = '0190a000-0000-7000-8000-0000000000b1';
const org = '0190a000-0000-7000-8000-0000000000aa';
const t = '2026-12-18T03:00:00.000Z';
const t2 = '2026-12-18T04:00:00.000Z';

describe('Booking reads (roadmap 6.7)', () => {
  it('My Bookings counts: each tab, and Past by filter (whole numbers, never negative)', () => {
    const counts = { active: 2, paymentDue: 1, past: { all: 5, completed: 3, cancelled: 2 } };
    expect(CustomerBookingCounts.parse(counts)).toEqual(counts);
    expect(CustomerBookingCounts.safeParse({ ...counts, active: -1 }).success).toBe(false);
    expect(CustomerBookingCounts.safeParse({ ...counts, paymentDue: 1.5 }).success).toBe(false);
    expect(CustomerBookingCounts.safeParse({ active: 2, paymentDue: 1 }).success).toBe(false);
  });

  it('My Bookings: a tab, Past’s filter, a page size and the next page’s cursor', () => {
    expect(CustomerBookingsQuery.parse({ tab: 'active' })).toEqual({ tab: 'active', filter: 'all', limit: 20 });
    expect(CustomerBookingsQuery.parse({ tab: 'past', filter: 'cancelled', limit: '5', cursor: 'abc' })).toEqual({ tab: 'past', filter: 'cancelled', limit: 5, cursor: 'abc' });
    expect(CustomerBookingsQuery.safeParse({ tab: 'later' }).success).toBe(false);
    expect(CustomerBookingsQuery.safeParse({ tab: 'past', limit: '51' }).success).toBe(false);
    expect(CustomerBookingsQuery.safeParse({ tab: 'past', filter: 'expired' }).success).toBe(false);
  });

  const customerCard = {
    id,
    type: 'standard',
    status: 'booked',
    provider: { orgId: org, name: 'Dingin AC' },
    review: null,
    service: { id, title: 'AC cleaning' },
    quantity: 2,
    services: [{ id, title: 'AC cleaning', quantity: 2, unitPrice: 150_000, hours: 1 }],
    startsAt: t,
    endsAt: t2,
    allDay: false,
    total: 300_000,
    confirmBy: null,
    reschedule: { status: 'pending', startsAt: t, endsAt: t2, allDay: false, answerBy: t },
    cancellation: null,
  };

  it('a My Bookings card: no admin fee, no reference; what the status line needs', () => {
    expect(CustomerBookingCard.parse(customerCard)).toEqual(customerCard);
    expect(CustomerBookingPage.parse({ items: [customerCard], nextCursor: null })).toEqual({ items: [customerCard], nextCursor: null });
    expect(CustomerBookingCard.parse({ ...customerCard, status: 'completed', review: { rating: 5, openUntil: null } }).review).toEqual({ rating: 5, openUntil: null });
    expect(CustomerBookingCard.safeParse({ ...customerCard, review: { rating: 6, openUntil: null } }).success).toBe(false);
    expect(CustomerBookingCard.parse({ ...customerCard, status: 'cancelled', reschedule: null, cancellation: 'declined' }).cancellation).toBe('declined');
  });

  it('a card lists every booked service (Book Now: 1–5; a quote: none, its prices are in the quote)', () => {
    const two = [
      { id, title: 'AC cleaning', quantity: 2, unitPrice: 150_000, hours: 1 },
      { id: org, title: 'AC freon refill', quantity: 1, unitPrice: 250_000, hours: 1 },
    ];
    expect(CustomerBookingCard.parse({ ...customerCard, services: two }).services).toEqual(two);
    expect(CustomerBookingCard.parse({ ...customerCard, type: 'quote', services: [] }).services).toEqual([]);
    expect(CustomerBookingCard.safeParse({ ...customerCard, services: undefined }).success).toBe(false);
    expect(BookedService.parse({ id: null, title: 'Full-day setup', quantity: 1, unitPrice: 900_000, hours: null }).hours).toBeNull();
  });

  it('a timeline step: when and who (a person’s name and role, or Sernus for the system)', () => {
    const step = { status: 'booked', at: t, by: { kind: 'member', name: 'Rina', role: 'admin' } };
    expect(TimelineStep.parse(step)).toEqual(step);
    expect(TimelineStep.parse({ status: 'on_the_way', at: null, by: null })).toMatchObject({ at: null });
    expect(TimelineStep.safeParse({ ...step, by: { kind: 'robot', name: null, role: null } }).success).toBe(false);
  });

  const timeline = [
    { status: 'pending', at: t, by: { kind: 'customer', name: 'Dewi', role: null } },
    { status: 'booked', at: t, by: { kind: 'member', name: 'Rina', role: 'admin' } },
    { status: 'on_the_way', at: null, by: null },
    { status: 'on_progress', at: null, by: null },
    { status: 'finished', at: null, by: null },
    { status: 'completed', at: null, by: null },
  ];
  const request = { id, status: 'declined', startsAt: t, endsAt: t2, allDay: false, requestedAt: t, answerBy: t, decidedAt: t, reason: 'Full' };

  it('the customer’s booking detail: Step N of 6, the timeline, the operator, the latest reschedule and any cancel', () => {
    const detail = {
      id,
      referenceNo: 'SRN-2612-0001',
      type: 'standard',
      status: 'booked',
      version: 2,
      provider: { orgId: org, name: 'Dingin AC' },
      review: null,
    review: null,
      service: { id, title: 'AC cleaning' },
      quantity: 2,
      services: [{ id, title: 'AC cleaning', quantity: 2, unitPrice: 150_000, hours: 1 }],
      unitPrice: 150_000,
      total: 300_000,
      startsAt: t,
      endsAt: t2,
      allDay: false,
      address: { address: 'Jl. Melati 12', details: null, lat: -6.2, lng: 106.9 },
      notes: null,
      photoMediaId: null,
      submittedAt: t,
      confirmBy: null,
      step: 2,
      timeline,
      operator: { name: 'Budi' },
      reschedule: request,
      cancellation: null,
      brief: null,
      quote: null,
      deposit: null,
    };
    expect(CustomerBookingDetail.parse(detail)).toEqual(detail);
    const cancelled = { ...detail, status: 'cancelled', step: null, cancellation: { kind: 'by_provider', at: t, by: { kind: 'member', name: 'Rina', role: 'owner' }, reasonCode: null, reason: 'Operator sick', photoMediaId: null } };
    expect(CustomerBookingDetail.parse(cancelled).cancellation).toMatchObject({ kind: 'by_provider', reason: 'Operator sick' });
    expect(CustomerBookingDetail.parse({ ...detail, type: 'quote', step: 7 }).step).toBe(7);
    expect(CustomerBookingDetail.safeParse({ ...detail, step: 8 }).success).toBe(false);
  });

  it('the provider inbox: New, Scheduled, Active, Payment and Past', () => {
    expect(ProviderInboxTab.options).toEqual(['new', 'scheduled', 'active', 'payment', 'past']);
    expect(ProviderBookingsQuery.parse({ tab: 'new' })).toEqual({ tab: 'new', limit: 20 });
  });

  const providerCard = {
    id,
    referenceNo: 'SRN-2612-0001',
    type: 'standard',
    status: 'booked',
    customer: { name: 'Dewi' },
    service: { id, title: 'AC cleaning' },
    quantity: 2,
    services: [{ id, title: 'AC cleaning', quantity: 2, unitPrice: 150_000, hours: 1 }],
    startsAt: t,
    endsAt: t2,
    allDay: false,
    total: 300_000,
    confirmBy: null,
    operator: { memberId: id, name: 'Budi' },
    reschedule: { status: 'pending', startsAt: t, endsAt: t2, allDay: false, answerBy: t },
    cancellation: null,
  };

  it('a provider card and detail: the customer’s name, who does it, what waits for an answer', () => {
    expect(ProviderBookingCard.parse(providerCard)).toEqual(providerCard);
    expect(ProviderBookingPage.parse({ items: [providerCard], nextCursor: 'x' }).nextCursor).toBe('x');
    const detail = {
      ...providerCard,
      version: 2,
      unitPrice: 150_000,
      adminFee: 5_000,
      adminFeeWaived: true,
      address: { address: 'Jl. Melati 12', details: 'Blue gate', lat: -6.2, lng: 106.9 },
      notes: 'Two units',
      photoMediaId: null,
      submittedAt: t,
      step: 2,
      timeline,
      reschedule: request,
      cancellation: { kind: 'by_customer', at: t, by: { kind: 'customer', name: 'Dewi', role: null }, reasonCode: 'other', reason: 'Moving house', photoMediaId: null },
      brief: { custom: true, projectName: 'Office AC overhaul', startDate: '2027-01-09', days: 2, budget: null, questions: [{ key: 'units', type: 'number', label: { en: 'Number of units' } }], answers: { units: 12 }, fileIds: [] },
      quote: null,
      deposit: null,
    };
    expect(ProviderBookingDetail.parse(detail)).toEqual(detail);
  });

  it('My jobs: Today, Upcoming, Done (30 days, how each ended)', () => {
    expect(OperatorJobsQuery.parse({ tab: 'done' })).toEqual({ tab: 'done' });
    expect(OperatorJobsQuery.safeParse({ tab: 'past' }).success).toBe(false);
    const job = {
      id,
      referenceNo: 'SRN-2612-0001',
      status: 'finished',
      customer: { name: 'Dewi' },
      service: { id, title: 'AC cleaning' },
      quantity: 1,
      services: [{ id, title: 'AC cleaning', quantity: 1, hours: 1 }],
      startsAt: t,
      endsAt: t2,
      allDay: false,
      address: { address: 'Jl. Melati 12', details: null, lat: -6.2, lng: 106.9 },
      ending: 'waiting_for_payment',
    };
    expect(OperatorJobCard.parse(job)).toEqual(job);
    // Operators see no prices (layout A, P02).
    expect(OperatorJobCard.parse({ ...job, services: [{ ...job.services[0], unitPrice: 150_000 }] }).services[0]).not.toHaveProperty('unitPrice');
    for (const ending of ['completed', 'cancelled_by_customer', 'cancelled_by_provider', 'auto_cancelled', null]) {
      expect(OperatorJobCard.safeParse({ ...job, ending }).success).toBe(true);
    }
  });
});
