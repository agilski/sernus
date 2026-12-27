import type { CustomerBooking, CustomerBookingCard, CustomerBookingPage, MediaView } from '@sernus/contracts';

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

/** What Book Now answers (the Booking sent screen): one AC cleaning, Fri 14 Nov 2026 10:30-11:30 in Jakarta. */
export const aCreatedBooking = (changes: Partial<CustomerBooking> = {}): CustomerBooking => ({
  id: BOOKING,
  referenceNo: 'SRN-2611-4821',
  type: 'standard',
  status: 'pending',
  providerOrgId: '0190a000-0000-7000-8000-0000000000b1',
  service: { id: '0190a000-0000-7000-8000-0000000000f1', title: 'AC cleaning' },
  quantity: 1,
  unitPrice: 150_000,
  services: [{ id: '0190a000-0000-7000-8000-0000000000f1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
  total: 150_000,
  startsAt: '2026-11-14T03:30:00.000Z',
  endsAt: '2026-11-14T04:30:00.000Z',
  allDay: false,
  address: { address: 'Jl. Merdeka No. 12, Bekasi', details: 'Gate code 1234', lat: -6.24, lng: 106.99 },
  notes: null,
  photoMediaId: null,
  submittedAt: '2026-11-13T09:00:00.000Z',
  confirmBy: '2026-11-14T02:30:00.000Z',
  addressSaved: null,
  brief: null,
  ...changes,
});

/** A booking photo as its uploader sees it. */
export const aMedia = (changes: Partial<MediaView> = {}): MediaView => ({
  id: '0190a000-0000-7000-8000-0000000000e1',
  purpose: 'booking_photo',
  status: 'ready',
  contentType: 'image/jpeg',
  size: 120_000,
  url: null,
  thumbnailUrl: null,
  urlExpiresAt: null,
  createdAt: '2026-11-13T09:00:00.000Z',
  ...changes,
});
