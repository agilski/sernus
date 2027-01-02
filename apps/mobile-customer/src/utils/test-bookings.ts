import type { CustomerBooking, CustomerBookingCard, CustomerBookingDetail, CustomerBookingPage, InvoiceView, JobEvidence, MediaView, MyReview, MyReviewState, PaymentScreen, PaymentView, RefundView, TrackingView } from '@sernus/contracts';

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

/** C03 booking detail: Booked AC cleaning, Fri 14 Nov 2026 10:30-11:30 in Jakarta, Rudi assigned. */
export const aBookingDetail = (changes: Partial<CustomerBookingDetail> = {}): CustomerBookingDetail => ({
  ...aBookingCard({ status: 'booked', startsAt: '2026-11-14T03:30:00.000Z', endsAt: '2026-11-14T04:30:00.000Z' }),
  referenceNo: 'SRN-2611-4821',
  version: 2,
  unitPrice: 150_000,
  address: { address: 'Jl. Merdeka No. 12', details: 'Gate code 1234', lat: -6.24, lng: 106.99 },
  notes: null,
  photoMediaId: null,
  submittedAt: '2026-11-12T12:05:00.000Z',
  step: 2,
  timeline: [
    { status: 'pending', at: '2026-11-12T12:05:00.000Z', by: { kind: 'customer', name: 'Dina', role: null } },
    { status: 'booked', at: '2026-11-12T13:10:00.000Z', by: { kind: 'member', name: 'Sari', role: 'admin' } },
    { status: 'on_the_way', at: null, by: null },
    { status: 'on_progress', at: null, by: null },
    { status: 'finished', at: null, by: null },
    { status: 'completed', at: null, by: null },
  ],
  reschedule: null,
  cancellation: null,
  brief: null,
  quote: null,
  deposit: null,
  operator: { name: 'Rudi Alamsyah' },
  ...changes,
});

/** A live trip for the booking above: last point at 10:12, 2.4 km away, arriving around 10:20 (Jakarta). */
export const aTrip = (changes: Partial<TrackingView> = {}): TrackingView => ({
  bookingId: BOOKING,
  status: 'active',
  startedAt: '2026-11-14T03:00:00.000Z',
  endedAt: null,
  lastPoint: { lat: -6.255, lng: 106.97, accuracy: 10, recordedAt: '2026-11-14T03:12:00.000Z' },
  distanceMeters: 2_400,
  etaAt: '2026-11-14T03:20:00.000Z',
  stale: false,
  travelledMeters: null,
  arrivedAt: null,
  customerNotThereFrom: null,
  lateAt: '2026-11-14T04:00:00.000Z',
  runningLate: false,
  ...changes,
});

/** A submitted final invoice (C03 5): AC cleaning plus a Freon top-up, the admin fee waived. */
export const anInvoice = (changes: Partial<InvoiceView> = {}): InvoiceView => ({
  bookingId: BOOKING,
  status: 'issued',
  version: 2,
  lines: [
    { description: 'AC cleaning', qty: 1, unitPrice: 150_000, amount: 150_000 },
    { description: 'Freon top-up', qty: 1, unitPrice: 100_000, amount: 100_000 },
  ],
  subtotal: 250_000,
  adminFee: 5_000,
  adminFeeWaived: true,
  adminFeeCharged: 0,
  total: 250_000,
  deposit: 0,
  balance: 250_000,
  issuedAt: '2026-11-14T04:30:00.000Z',
  updatedAt: '2026-11-14T04:30:00.000Z',
  warranties: [],
  ...changes,
});

/** A payment of the final invoice, waiting for the provider. */
export const aPayment = (changes: Partial<PaymentView> = {}): PaymentView => ({
  id: '0190a000-0000-7000-8000-0000000000f1',
  method: 'bank_transfer',
  amount: 250_000,
  status: 'pending',
  proof: { id: '0190a000-0000-7000-8000-0000000000f2', status: 'ready', url: 'https://cdn.example.com/proof.jpg', thumbnailUrl: null, urlExpiresAt: null },
  submittedAt: '2026-11-14T06:05:00.000Z',
  decidedAt: null,
  rejection: null,
  cashNotReceived: null,
  ...changes,
});

/** The payment screen of the invoice: all three methods, nothing paid yet. */
export const aPaymentScreen = (changes: Partial<PaymentScreen> = {}): PaymentScreen => ({
  bookingId: BOOKING,
  purpose: 'invoice',
  amount: 250_000,
  methods: ['bank_transfer', 'qris', 'cash'],
  bank: { bank: 'bca', accountNumber: '1234567890', accountHolder: 'AC Teknik Jaya' },
  qris: { url: 'https://cdn.example.com/qris.png', urlExpiresAt: null },
  canPay: true,
  customerDidntPayOpensAt: null,
  paymentProblemOpensAt: null,
  dueBy: null,
  payments: [],
  ...changes,
});

/** The job's work evidence: three photos and the note. */
export const anEvidence = (changes: Partial<JobEvidence> = {}): JobEvidence => ({
  bookingId: BOOKING,
  photosRequired: true,
  photos: [1, 2, 3].map((n) => ({
    id: `0190a000-0000-7000-8000-00000000e00${n}`,
    status: 'ready' as const,
    url: `https://cdn.example.com/e${n}.jpg`,
    thumbnailUrl: `https://cdn.example.com/e${n}-t.jpg`,
    urlExpiresAt: null,
    addedAt: '2026-11-14T04:20:00.000Z',
  })),
  note: 'Cleaned the coil and flushed the drain line.',
  editable: false,
  ...changes,
});

/** The customer's review of the booking: four stars, posted Sat 14 Nov 2026 13:05 (Jakarta), editable for a day. */
export const aMyReview = (changes: Partial<MyReview> = {}): MyReview => ({
  id: '0190a000-0000-7000-8000-0000000000c1',
  bookingId: BOOKING,
  rating: 4,
  comment: 'Fast and tidy. Arrived on time.',
  postedAt: '2026-11-14T06:05:00.000Z',
  editedAt: null,
  editableUntil: '2026-11-15T06:05:00.000Z',
  hidden: false,
  reply: null,
  sernus: null,
  ...changes,
});

/** A Completed booking's review state: open for 30 days, nothing written yet. */
export const aMyReviewState = (changes: Partial<MyReviewState> = {}): MyReviewState => ({ openUntil: '2026-12-14T06:05:00.000Z', review: null, ...changes });

/**
 * C06 1 Requested: "New building AC setup" for Sat 5 - Sun 6 Dec 2026 (Jakarta), 12 AC units, a
 * budget of Rp 40-60 million, sent Thu 19 Nov 14:20. The provider can quote until Fri 4 Dec 18:00.
 */
export const aQuoteRequest = (changes: Partial<CustomerBookingDetail> = {}): CustomerBookingDetail =>
  aBookingDetail({
    type: 'quote',
    status: 'quote_requested',
    referenceNo: 'SRN-2611-0610',
    service: { id: '0190a000-0000-7000-8000-0000000000d2', title: 'New building AC setup' },
    services: [],
    startsAt: '2026-12-04T17:00:00.000Z',
    endsAt: '2026-12-06T17:00:00.000Z',
    allDay: true,
    total: 0,
    version: 1,
    address: { address: 'Jl. Melati No. 5, Bekasi Selatan, Bekasi', details: null, lat: -6.2383, lng: 106.9756 },
    notes: 'New 3-floor office, split units',
    submittedAt: '2026-11-19T07:20:00.000Z',
    step: 1,
    timeline: [
      { status: 'quote_requested', at: '2026-11-19T07:20:00.000Z', by: { kind: 'customer', name: 'Dina', role: null } },
      ...(['quote_sent', 'deposit_due', 'booked', 'on_progress', 'finished', 'completed'] as const).map((status) => ({ status, at: null, by: null })),
    ],
    brief: {
      custom: false,
      projectName: null,
      startDate: '2026-12-05',
      days: 2,
      budget: { min: 40_000_000, max: 60_000_000 },
      questions: [{ key: 'units', type: 'number', label: { en: 'AC units' } }],
      answers: { units: 12 },
      fileIds: [],
    },
    operator: null,
    ...changes,
  });

/**
 * C06 2 Quote received: revision 1 of "New building AC setup", Rp 52.500.000 (admin fee waived) with a
 * 30% deposit of Rp 15.750.000, for Sat 5 - Sun 6 Dec 08:00-17:00, sent Thu 19 Nov 16:00 and open until
 * Sat 21 Nov 18:00 (Jakarta).
 */
export const aSentQuote = (changes: Partial<CustomerBookingDetail> = {}): CustomerBookingDetail =>
  aQuoteRequest({
    status: 'quote_sent',
    step: 2,
    total: 52_500_000,
    version: 2,
    timeline: [
      { status: 'quote_requested', at: '2026-11-19T07:20:00.000Z', by: { kind: 'customer', name: 'Dina', role: null } },
      { status: 'quote_sent', at: '2026-11-19T09:00:00.000Z', by: { kind: 'member', name: 'Budi', role: 'admin' } },
      ...(['deposit_due', 'booked', 'on_progress', 'finished', 'completed'] as const).map((status) => ({ status, at: null, by: null })),
    ],
    quote: {
      revision: 1,
      lines: [
        { description: 'AC units and install', qty: 1, unitPrice: 30_000_000, amount: 30_000_000 },
        { description: 'Piping, 150 m', qty: 150, unitPrice: 150_000, amount: 22_500_000 },
      ],
      subtotal: 52_500_000,
      adminFee: 5_000,
      adminFeeWaived: true,
      adminFeeCharged: 0,
      total: 52_500_000,
      deposit: { percent: 30, amount: 15_750_000 },
      schedule: [
        { date: '2026-12-05', start: '08:00', end: '17:00' },
        { date: '2026-12-06', start: '08:00', end: '17:00' },
      ],
      terms: { template: 'standard', body: 'Refundable until 7 days before the start. No refund after that.' },
      expiresAt: '2026-11-21T11:00:00.000Z',
      sentAt: '2026-11-19T09:00:00.000Z',
    },
    ...changes,
  });

const QUOTE_STEPS = ['quote_requested', 'quote_sent', 'deposit_due', 'booked', 'on_progress', 'finished', 'completed'] as const;
type QuoteStep = (typeof QUOTE_STEPS)[number];
/** When each step happened (Jakarta): accepted Fri 20 Nov 09:00, deposit confirmed 12:00, started Sat 5 Dec 08:05, finished Sun 6 Dec 17:00, paid 19:00. */
const QUOTE_AT: Record<QuoteStep, string> = {
  quote_requested: '2026-11-19T07:20:00.000Z',
  quote_sent: '2026-11-19T09:00:00.000Z',
  deposit_due: '2026-11-20T02:00:00.000Z',
  booked: '2026-11-20T05:00:00.000Z',
  on_progress: '2026-12-05T01:05:00.000Z',
  finished: '2026-12-06T10:00:00.000Z',
  completed: '2026-12-06T12:00:00.000Z',
};
const QUOTE_BY: Record<QuoteStep, CustomerBookingDetail['timeline'][number]['by']> = {
  quote_requested: { kind: 'customer', name: 'Dina', role: null },
  quote_sent: { kind: 'member', name: 'Budi', role: 'admin' },
  deposit_due: { kind: 'customer', name: 'Dina', role: null },
  booked: { kind: 'member', name: 'Budi', role: 'admin' },
  on_progress: { kind: 'member', name: 'Rizky Pratama', role: 'operator' },
  finished: { kind: 'member', name: 'Rizky Pratama', role: 'operator' },
  completed: { kind: 'member', name: 'Budi', role: 'admin' },
};

/**
 * The accepted quote of `aSentQuote` at a later step (C06 3-7): its deposit of Rp 15.750.000 due by
 * Sun 22 Nov 18:00 (Jakarta) in Deposit due, paid Fri 20 Nov 12:00 from Booked on.
 */
export const aQuoteAt = (status: Exclude<QuoteStep, 'quote_requested' | 'quote_sent'>, changes: Partial<CustomerBookingDetail> = {}): CustomerBookingDetail => {
  const reached = QUOTE_STEPS.indexOf(status);
  return aSentQuote({
    status,
    step: reached + 1,
    version: reached + 2,
    timeline: QUOTE_STEPS.map((s, i) => (i <= reached ? { status: s, at: QUOTE_AT[s], by: QUOTE_BY[s] } : { status: s, at: null, by: null })),
    deposit:
      status === 'deposit_due'
        ? { amount: 15_750_000, balance: 36_750_000, dueBy: '2026-11-22T11:00:00.000Z', proofWaiting: false, paidAt: null }
        : { amount: 15_750_000, balance: 36_750_000, dueBy: null, proofWaiting: false, paidAt: QUOTE_AT.booked },
    ...changes,
  });
};

/** The quote's final invoice (C06 6): its quote lines, Rp 52.500.000, the deposit paid and Rp 36.750.000 left, sent Sun 6 Dec 17:00. */
export const aQuoteInvoice = (changes: Partial<InvoiceView> = {}): InvoiceView =>
  anInvoice({
    lines: [
      { description: 'AC units and install', qty: 1, unitPrice: 30_000_000, amount: 30_000_000 },
      { description: 'Piping, 150 m', qty: 150, unitPrice: 150_000, amount: 22_500_000 },
    ],
    subtotal: 52_500_000,
    total: 52_500_000,
    deposit: 15_750_000,
    balance: 36_750_000,
    issuedAt: QUOTE_AT.finished,
    updatedAt: QUOTE_AT.finished,
    ...changes,
  });

/** The deposit's payment screen (C06 Quote Payment Deposit): transfer or QRIS, due by Sun 22 Nov 18:00. */
export const aDepositScreen = (changes: Partial<PaymentScreen> = {}): PaymentScreen =>
  aPaymentScreen({ purpose: 'deposit', amount: 15_750_000, methods: ['bank_transfer', 'qris'], dueBy: '2026-11-22T11:00:00.000Z', ...changes });

/** The provider cancelled the Booked quote at the customer's request on Wed 25 Nov 10:00 (Jakarta): a full refund due by Sat 28 Nov. */
export const aRefund = (changes: Partial<RefundView> = {}): RefundView => ({
  bookingId: BOOKING,
  status: 'due',
  amount: 15_750_000,
  deposit: 15_750_000,
  askedBy: 'customer',
  reason: 'Customer asked to cancel',
  cancelledAt: '2026-11-25T03:00:00.000Z',
  dueBy: '2026-11-28T03:00:00.000Z',
  proof: null,
  refundedAt: null,
  ...changes,
});

/** `aQuoteAt` cancelled at `step` (4 Booked by default) with `cancellation`. */
export const aCancelledQuote = (
  cancellation: NonNullable<CustomerBookingDetail['cancellation']>,
  from: 'deposit_due' | 'booked' = 'booked',
  changes: Partial<CustomerBookingDetail> = {},
): CustomerBookingDetail => ({ ...aQuoteAt(from, changes), status: 'cancelled', step: null, cancellation });
