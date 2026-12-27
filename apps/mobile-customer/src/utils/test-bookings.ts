import type { CustomerBookingCard, CustomerBookingPage } from '@sernus/contracts';

/** Builders for My Bookings data (C04, Home's active booking): pass what a test changes. */

export const BOOKING = '0190a000-0000-7000-8000-0000000000d1';

export const aBookingCard = (changes: Partial<CustomerBookingCard> = {}): CustomerBookingCard => ({
  id: BOOKING,
  type: 'standard',
  status: 'on_the_way',
  service: { id: '0190a000-0000-7000-8000-0000000000f1', title: 'AC cleaning' },
  quantity: 1,
  services: [{ id: '0190a000-0000-7000-8000-0000000000f1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
  // Fri 14 Nov 2025, 10:30 in Jakarta.
  startsAt: '2025-11-14T03:30:00.000Z',
  endsAt: '2025-11-14T04:30:00.000Z',
  allDay: false,
  total: 150_000,
  confirmBy: null,
  reschedule: null,
  cancellation: null,
  provider: { orgId: '0190a000-0000-7000-8000-0000000000b1', name: 'AC Teknik Jaya' },
  review: null,
  ...changes,
});

export const aBookingPage = (items: CustomerBookingCard[] = [aBookingCard()], nextCursor: string | null = null): CustomerBookingPage => ({ items, nextCursor });
