import {
  type BriefQuestion,
  canTransition,
  depositAmount,
  depositDueBy,
  depositRetryDueBy,
  INVOICE_SUBTOTAL_MAX,
  MAX_BOOKING_SERVICES,
  invoiceTotals,
  pendingDeadline,
  quoteDeadline,
  rescheduleAnswerDeadline,
  rescheduleRequestDeadline,
  customerNotThereOpensAt,
  technicianDidntComeOpensAt,
  tripOpensAt,
  type BookingStatus,
  type BookingType,
  type CustomerCancelReason,
  type NoShowCode,
  type QuoteTermsTemplate,
  type ProviderMemberRole,
  type RefundAskedBy,
  type RefundChoice,
  type RescheduleRequestStatus,
} from '@sernus/contracts';
import { AggregateRoot, newId, type DomainEvent } from '../../../shared/domain/index.js';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';

/** No cancel (or reschedule) from this long before the start (the lock window). */
const LOCK_MINUTES = 120;
const MAX_REASON = 500;

/**
 * Who asks for a change. The use case resolves it from the auth context: a member's org and role
 * from their membership, `assigned` from dispatch (is this the booking's assigned member).
 */
export type BookingActor =
  | { kind: 'customer'; userId: string }
  | { kind: 'member'; userId: string; orgId: string; role: ProviderMemberRole; assigned: boolean }
  | { kind: 'system' };

type Member = Extract<BookingActor, { kind: 'member' }>;

/** How a booking ended up Cancelled; null for any other status change. */
export type Cancellation = 'declined' | 'by_customer' | 'by_provider' | 'auto_cancelled' | 'provider_suspended' | 'customer_banned' | NoShowCode;

/** Where the job is, as given at Submit (a saved address is copied, so later edits don't move it). */
export interface BookingAddress {
  address: string;
  details: string | null;
  lat: number;
  lng: number;
}

/** A booking's time: a start and end, or a whole day (from the day's opening to its closing). */
export interface BookingTime {
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
}

/**
 * A customer's request to move a Booked booking (6.6). The booking keeps its time while it waits;
 * one waits at a time, and it expires unanswered at `answerBy` (1 hour before the current start).
 */
export interface RescheduleRequest extends BookingTime {
  id: string;
  status: RescheduleRequestStatus;
  requestedBy: string;
  requestedAt: Date;
  answerBy: Date;
  /** Who closed it (the customer withdrawing, the Owner or an Admin answering); null for the system. */
  decidedBy: string | null;
  decidedAt: Date | null;
  /** The provider's reason when declined. */
  reason: string | null;
}

/** A quote request's brief (12.1): what the customer asked for, beyond the time, address and notes. */
export interface QuoteBrief {
  /** No service: the provider sees the customer's project name, labelled Custom request. */
  custom: boolean;
  projectName: string | null;
  /** The first requested date (provider's calendar) and how many days in a row. */
  startDate: string;
  days: number;
  budget: { min: number | null; max: number | null } | null;
  /** The category's questions as asked (key, type, wording), so a later category edit changes nothing (13.3). */
  questions: BriefQuestion[];
  answers: Record<string, number | string>;
  fileIds: string[];
}

/** What the provider puts in a quote (12.2); the money is worked out from the lines and the booking's admin fee. */
export interface QuoteInput {
  lines: { description: string; qty: number; unitPrice: number }[];
  /** The working days on the provider's calendar, in date order, with HH:mm times. */
  schedule: { date: string; start: string; end: string }[];
  deposit: { percent: number } | null;
  terms: { template: QuoteTermsTemplate; body: string };
  expiresAt: Date;
}

/** A sent quote: the latest revision (older ones are kept, never shown). */
export interface Quote extends QuoteInput {
  revision: number;
  sentAt: Date;
  sentBy: string;
}

const copyQuote = (q: Quote): Quote => ({
  ...q,
  lines: q.lines.map((l) => ({ ...l })),
  schedule: q.schedule.map((d) => ({ ...d })),
  deposit: q.deposit ? { ...q.deposit } : null,
  terms: { ...q.terms },
});

/**
 * A quote's deposit once accepted (12.3): due by `dueBy` (24 hours after accepting, 6 more after a
 * rejection, never past `latest`, 6 hours before the first day); `proofAt` while a proof waits for
 * the provider (nothing expires then); `paidAt` once confirmed.
 */
export interface Deposit {
  amount: number;
  dueBy: Date;
  latest: Date;
  proofAt: Date | null;
  paidAt: Date | null;
}

export interface BookingProps {
  id: string;
  referenceNo: string;
  type: BookingType;
  customerId: string;
  orgId: string;
  /** The booked service; null for a custom quote request. */
  listingId: string | null;
  /** Snapshots at Submit: later edits don't change the booking. The first service (a quote: the requested one). */
  serviceTitle: string;
  quantity: number;
  unitPrice: number;
  total: number;
  /** Book Now: every booked service in order (1–5), done back to back in one visit; a quote: none. */
  services: BookedLine[];
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  address: BookingAddress;
  notes: string | null;
  photoMediaId: string | null;
  status: BookingStatus;
  /** Rp 5.000 and whether it was waived, as they were at Submit. */
  adminFee: number;
  adminFeeWaived: boolean;
  submittedAt: Date;
  /** The reschedule request waiting for an answer, if any. */
  reschedule: RescheduleRequest | null;
  /** A quote's brief; null for Book Now. */
  brief: QuoteBrief | null;
  /** The latest sent quote (12.2); null until one is sent. */
  quote: Quote | null;
  /** The accepted quote's deposit (12.3); null without one. */
  deposit: Deposit | null;
  /** The version loaded; the repository saves only if it is still this, then adds one. */
  version: number;
}

/** One booked service, as it was at Submit. `hours` per unit; null for a full-day service. */
export interface BookedLine {
  listingId: string;
  title: string;
  quantity: number;
  unitPrice: number;
  hours: number | null;
}

export interface NewBooking {
  id: string;
  referenceNo: string;
  customerId: string;
  orgId: string;
  /** 1–5 different services, in the order the customer added them. */
  services: BookedLine[];
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  adminFee: { amount: number; waived: boolean };
  address: { address: string; details?: string | null; lat: number; lng: number };
  notes?: string | null;
  photoMediaId?: string | null;
  now: Date;
}

/** A customer's quote request (12.1): whole days from the first date's 00:00 to the last's end, on the provider's calendar. */
export interface NewQuoteRequest {
  id: string;
  referenceNo: string;
  customerId: string;
  orgId: string;
  /** Null for a custom request. */
  listingId: string | null;
  /** The quote service's title, or a custom request's project name. */
  title: string;
  startsAt: Date;
  endsAt: Date;
  address: { address: string; details?: string | null; lat: number; lng: number };
  notes?: string | null;
  brief: QuoteBrief;
  adminFee: { amount: number; waived: boolean };
  now: Date;
}

/** One `booking_status_history` row, written in the same transaction as the change. */
export interface StatusChange {
  /** Time-ordered (UUIDv7): the apps catch up on changes after the last id they saw. */
  id: string;
  from: BookingStatus | null;
  to: BookingStatus;
  actorKind: BookingActor['kind'];
  actorId: string | null;
  actorRole: ProviderMemberRole | null;
  /** Free text: the provider's reason, or the customer's optional note. */
  reason: string | null;
  /** The customer's picked cancel reason, or a no-show's code. */
  reasonCode: CancelCode | null;
  /** A file that goes with the change: the "Customer not there" photo (8.3). */
  mediaId: string | null;
  at: Date;
}

/** A customer picks a reason (an optional note goes with it); the Owner or an Admin writes theirs. */
export type CancelReason = { code: CustomerCancelReason; note?: string | null } | { text: string };

/** What a history row's reason_code holds. */
/**
 * `provider_suspended`: the system cancelled it because Sernus suspended the business (13.3);
 * `customer_banned`: because Sernus banned the customer (13.3).
 */
export type CancelCode = CustomerCancelReason | NoShowCode | 'provider_suspended' | 'customer_banned';

export type BookingCreated = DomainEvent<
  'BookingCreated',
  { bookingId: string; referenceNo: string; type: BookingType; orgId: string; customerId: string; listingId: string | null; startsAt: string; endsAt: string; allDay: boolean }
>;
/** A still-Pending booking's reminder to the provider to confirm or decline (every 2 hours before the start); a quote request's to send the quote (12 hours before). */
export type BookingPendingReminder = DomainEvent<'BookingPendingReminder', { bookingId: string; orgId: string; type: BookingType; startsAt: string; confirmBy: string }>;
/** The customer changed a quote request's brief while Quote requested (12.1); `datesChanged` moves its timers. */
export type QuoteBriefEdited = DomainEvent<'QuoteBriefEdited', { bookingId: string; orgId: string; customerId: string; startsAt: string; datesChanged: boolean }>;
/** A quote (or a revision) went to the customer (12.2): its expiry job, the customer's line. */
export type QuoteSent = DomainEvent<'QuoteSent', { bookingId: string; orgId: string; customerId: string; revision: number; expiresAt: string; total: number }>;
/** A Booked booking's start is near (2 hours, 10.2): the customer and the member on the job are reminded. */
/** A deposit to pay by `dueBy` (12.3): on accepting, and again after a rejected proof (timers follow it). */
export type DepositDue = DomainEvent<'DepositDue', { bookingId: string; orgId: string; customerId: string; amount: number; dueBy: string }>;
/** The deposit reminder job, while still due and no proof waits (for notifications). */
export type DepositReminderDue = DomainEvent<'DepositReminderDue', { bookingId: string; orgId: string; customerId: string; amount: number; dueBy: string }>;

/** A Booked quote job with nobody in charge, 24 and 2 hours before its first day (12.4): the Owner and Admins are reminded. */
export type PicReminderDue = DomainEvent<'PicReminderDue', { bookingId: string; orgId: string; startsAt: string }>;
export type AppointmentReminderDue = DomainEvent<'AppointmentReminderDue', { bookingId: string; orgId: string; customerId: string; startsAt: string }>;
type TimeView = { startsAt: string; endsAt: string; allDay: boolean };
/** The booking's time changed: a Pending booking moved, or a Booked one's request accepted. */
export type BookingRescheduled = DomainEvent<
  'BookingRescheduled',
  { bookingId: string; orgId: string; customerId: string; status: BookingStatus; from: TimeView; to: TimeView; requestId: string | null; actorKind: BookingActor['kind']; actorId: string | null }
>;
export type RescheduleRequested = DomainEvent<
  'RescheduleRequested',
  { bookingId: string; orgId: string; customerId: string; requestId: string; startsAt: string; endsAt: string; allDay: boolean; answerBy: string }
>;
/** A request no longer waits: accepted, declined, withdrawn, expired, or closed by a cancel or the job starting. */
export type RescheduleRequestClosed = DomainEvent<
  'RescheduleRequestClosed',
  {
    bookingId: string;
    orgId: string;
    customerId: string;
    requestId: string;
    outcome: Exclude<RescheduleRequestStatus, 'pending'>;
    actorKind: BookingActor['kind'];
    actorId: string | null;
    actorRole: ProviderMemberRole | null;
  }
>;

/** The one event for every status change; consumers switch on `to`. */
export type BookingStatusChanged = DomainEvent<
  'BookingStatusChanged',
  {
    /** The history row's id (BookingUpdate.id for the apps). */
    changeId: string;
    bookingId: string;
    referenceNo: string;
    type: BookingType;
    orgId: string;
    customerId: string;
    from: BookingStatus | null;
    to: BookingStatus;
    actorKind: BookingActor['kind'];
    actorId: string | null;
    actorRole: ProviderMemberRole | null;
    /** Ids and codes only: the reason text stays in the history row. */
    cancellation: Cancellation | null;
    /** A quote cancelled after its deposit (12.5): what goes back and who asked; absent otherwise. */
    refund?: { amount: number; askedBy: RefundAskedBy };
  }
>;

const invalid = (message: string) => new RuleViolationError('INVALID_BOOKING', message);
const dateNotOffered = () => new RuleViolationError('QUOTE_DATE_NOT_OFFERED', 'A quote request must come in more than 6 hours before its first date starts');
/** When the provider must answer by: Pending's auto-cancel (1 hour before), a quote request's (6 hours before the first date); null once answered. */
export const confirmByOf = (b: Pick<BookingProps, 'type' | 'status' | 'startsAt'>): Date | null =>
  b.status === 'pending' ? pendingDeadline(b.startsAt) : b.status === 'quote_requested' ? quoteDeadline(b.startsAt) : null;

const copyBrief = (b: QuoteBrief): QuoteBrief => ({ ...b, budget: b.budget ? { ...b.budget } : null, answers: { ...b.answers }, fileIds: [...b.fileIds] });
const isMoney = (n: number) => Number.isSafeInteger(n) && n >= 0;

export class Booking extends AggregateRoot {
  #history: StatusChange[] = [];
  #rescheduleWrites: RescheduleRequest[] = [];
  #briefChanged = false;
  #quoteSent = false;
  #depositChanged = false;
  /** Set by a cancel with a refund, for the status event it raises. */
  #refund: { amount: number; askedBy: RefundAskedBy } | null = null;

  private constructor(private props: BookingProps) {
    super();
  }

  /** A customer's Book Now: Pending until the provider confirms or declines it. */
  static create(input: NewBooking): Booking {
    const { now, adminFee, address, notes, photoMediaId, services, ...rest } = input;
    if (services.length < 1 || services.length > MAX_BOOKING_SERVICES) throw invalid(`A booking holds 1 to ${MAX_BOOKING_SERVICES} services`);
    if (new Set(services.map((l) => l.listingId)).size !== services.length) throw invalid('Each service once, with its quantity');
    if (services.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1)) throw invalid('Quantity must be a whole number from 1');
    if (services.some((l) => !isMoney(l.unitPrice)) || !isMoney(adminFee.amount)) throw invalid('Prices are whole Rupiah, not negative');
    const first = services[0]!;
    if (rest.endsAt <= rest.startsAt) throw invalid('A booking must end after it starts');
    if (rest.startsAt <= now) throw invalid('A booking must start in the future');
    if (!address.address.trim()) throw invalid('A booking needs an address');
    const booking = new Booking({
      ...rest,
      listingId: first.listingId,
      serviceTitle: first.title,
      quantity: first.quantity,
      unitPrice: first.unitPrice,
      services: services.map((l) => ({ ...l })),
      address: { address: address.address.trim(), details: blankToNull(address.details), lat: address.lat, lng: address.lng },
      notes: blankToNull(notes),
      photoMediaId: photoMediaId ?? null,
      type: 'standard',
      total: services.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0),
      status: 'pending',
      adminFee: adminFee.amount,
      adminFeeWaived: adminFee.waived,
      submittedAt: now,
      reschedule: null,
      brief: null,
      quote: null,
      deposit: null,
      version: 0,
    });
    const p = booking.props;
    booking.raise({
      type: 'BookingCreated',
      occurredAt: now,
      payload: { bookingId: p.id, referenceNo: p.referenceNo, type: p.type, orgId: p.orgId, customerId: p.customerId, listingId: p.listingId, startsAt: p.startsAt.toISOString(), endsAt: p.endsAt.toISOString(), allDay: p.allDay },
    } satisfies BookingCreated);
    booking.record(null, 'pending', { kind: 'customer', userId: p.customerId }, now, null, null);
    return booking;
  }

  /** A customer's Request a Quote (12.1): Quote requested until the provider sends a quote, declines it or it auto-cancels. */
  static requestQuote(input: NewQuoteRequest): Booking {
    const { now, adminFee, address, notes, brief, title, ...rest } = input;
    if (brief.custom !== (rest.listingId === null)) throw invalid('A custom request has no service; a named one has');
    if (!Number.isInteger(brief.days) || brief.days < 1) throw invalid('A request covers at least one day');
    if (rest.endsAt <= rest.startsAt) throw invalid('A request must end after it starts');
    if (!isMoney(adminFee.amount)) throw invalid('Prices are whole Rupiah, not negative');
    if (!address.address.trim()) throw invalid('A request needs an address');
    if (now >= quoteDeadline(rest.startsAt)) throw dateNotOffered();
    const booking = new Booking({
      ...rest,
      serviceTitle: title.trim(),
      quantity: 1,
      unitPrice: 0,
      total: 0,
      services: [],
      allDay: true,
      address: { address: address.address.trim(), details: blankToNull(address.details), lat: address.lat, lng: address.lng },
      notes: blankToNull(notes),
      photoMediaId: null,
      type: 'quote',
      status: 'quote_requested',
      adminFee: adminFee.amount,
      adminFeeWaived: adminFee.waived,
      submittedAt: now,
      reschedule: null,
      brief: copyBrief(brief),
      quote: null,
      deposit: null,
      version: 0,
    });
    const p = booking.props;
    booking.raise({
      type: 'BookingCreated',
      occurredAt: now,
      payload: { bookingId: p.id, referenceNo: p.referenceNo, type: p.type, orgId: p.orgId, customerId: p.customerId, listingId: p.listingId, startsAt: p.startsAt.toISOString(), endsAt: p.endsAt.toISOString(), allDay: p.allDay },
    } satisfies BookingCreated);
    booking.record(null, 'quote_requested', { kind: 'customer', userId: p.customerId }, now, null, null);
    return booking;
  }

  static restore(props: BookingProps): Booking {
    return new Booking({ ...props, services: props.services.map((l) => ({ ...l })), address: { ...props.address }, reschedule: props.reschedule ? { ...props.reschedule } : null, brief: props.brief ? copyBrief(props.brief) : null, quote: props.quote ? copyQuote(props.quote) : null });
  }

  snapshot(): BookingProps {
    return { ...this.props, services: this.props.services.map((l) => ({ ...l })), address: { ...this.props.address }, reschedule: this.reschedule(), brief: this.props.brief ? copyBrief(this.props.brief) : null, quote: this.props.quote ? copyQuote(this.props.quote) : null, deposit: this.props.deposit ? { ...this.props.deposit } : null };
  }

  /** True once after a quote (or a revision) was sent in this unit of work: the repository adds its row. */
  pullQuoteWrite(): boolean {
    const sent = this.#quoteSent;
    this.#quoteSent = false;
    return sent;
  }

  /**
   * Send a quote, or a revision while Quote sent (12.2): the Owner or an Admin. A request gets its
   * first quote only before its cutoff (6 hours before the first requested date). The quote's days
   * become the booking's time and its total the price (one unit). The expiry must be after now and
   * no later than `latestExpiry` (6 hours before the quote's first day, worked out on the provider's calendar).
   */
  sendQuote({ actor, now, quote, time, latestExpiry }: { actor: BookingActor; now: Date; quote: QuoteInput; time: { startsAt: Date; endsAt: Date }; latestExpiry: Date }): void {
    const p = this.props;
    if (p.status !== 'quote_requested' && p.status !== 'quote_sent') throw this.transitionError('quote_sent');
    this.requireManager(actor);
    if (p.status === 'quote_requested' && now >= quoteDeadline(p.startsAt)) throw new RuleViolationError('QUOTE_TOO_LATE', 'This request is past its time for a quote');
    if (time.endsAt <= time.startsAt || latestExpiry <= now) throw new RuleViolationError('QUOTE_SCHEDULE_INVALID', 'The first day is too soon for a quote');
    if (quote.expiresAt <= now || quote.expiresAt > latestExpiry) {
      throw new RuleViolationError('QUOTE_EXPIRY_INVALID', 'Pick an expiry before 6 hours ahead of the first day', { latest: latestExpiry.toISOString() });
    }
    const { subtotal, total } = invoiceTotals(quote.lines, { amount: p.adminFee, waived: p.adminFeeWaived });
    if (subtotal <= 0) throw new RuleViolationError('QUOTE_EMPTY', 'The quote needs an amount to pay');
    if (subtotal > INVOICE_SUBTOTAL_MAX) throw new RuleViolationError('QUOTE_TOO_LARGE', 'The quote is over Rp 1.000.000.000', { max: INVOICE_SUBTOTAL_MAX });
    const sent: Quote = copyQuote({ ...quote, revision: (p.quote?.revision ?? 0) + 1, sentAt: now, sentBy: actor.kind === 'member' ? actor.userId : '' });
    Object.assign(p, { startsAt: time.startsAt, endsAt: time.endsAt, allDay: false, quantity: 1, unitPrice: total, total, quote: sent });
    this.#quoteSent = true;
    if (p.status === 'quote_requested') this.move('quote_sent', actor, now, null, null);
    this.raise({
      type: 'QuoteSent',
      occurredAt: now,
      payload: { bookingId: p.id, orgId: p.orgId, customerId: p.customerId, revision: sent.revision, expiresAt: sent.expiresAt.toISOString(), total },
    } satisfies QuoteSent);
  }

  /** The expiry job: a quote still not accepted at its expiry → Expired (system); false otherwise. */
  expireQuote({ now }: { now: Date }): boolean {
    const q = this.props.quote;
    if (this.props.status !== 'quote_sent' || !q || now < q.expiresAt) return false;
    this.move('expired', { kind: 'system' }, now, null, null);
    return true;
  }

  /**
   * The customer accepts the latest revision and its terms (12.3), before its expiry: without a
   * deposit → Booked; with one → Deposit due by 24 hours from now, never past `latestDeposit`
   * (6 hours before the first day, on the provider's calendar). The use case holds the days with it.
   */
  acceptQuote({ actor, now, revision, latestDeposit }: { actor: BookingActor; now: Date; revision: number; latestDeposit: Date }): void {
    const p = this.props;
    const q = p.quote;
    if (p.status !== 'quote_sent' || !q) throw this.transitionError('booked');
    if (actor.kind !== 'customer' || actor.userId !== p.customerId) throw new ForbiddenError('Only the customer can accept this quote');
    if (revision !== q.revision) throw new RuleViolationError('QUOTE_REVISION_STALE', 'A newer quote is available', { latest: q.revision });
    if (now >= q.expiresAt) throw new RuleViolationError('QUOTE_EXPIRED', 'This quote has expired');
    if (!q.deposit) {
      this.move('booked', actor, now, null, null);
      return;
    }
    p.deposit = { amount: depositAmount(p.total, q.deposit.percent), dueBy: depositDueBy(now, latestDeposit), latest: latestDeposit, proofAt: null, paidAt: null };
    this.#depositChanged = true;
    this.move('deposit_due', actor, now, null, null);
    this.raiseDepositDue(now);
  }

  /** True once after the deposit changed in this unit of work: the repository writes it. */
  pullDepositWrite(): boolean {
    const changed = this.#depositChanged;
    this.#depositChanged = false;
    return changed;
  }

  /** Billing took the customer's deposit proof (12.3): the deadline pauses until the provider decides. */
  depositProofSubmitted({ actor, now }: { actor: BookingActor; now: Date }): void {
    const d = this.dueDeposit();
    if (actor.kind !== 'customer' || actor.userId !== this.props.customerId) throw new ForbiddenError('Only the customer pays the deposit');
    if (d.proofAt) throw proofWaiting();
    if (now >= d.dueBy) throw new RuleViolationError('DEPOSIT_OVERDUE', 'The time to pay the deposit has passed');
    d.proofAt = now;
    this.#depositChanged = true;
  }

  /**
   * Billing rejected the proof: the customer pays again by the later of the old deadline and 6 hours
   * from now, never past the cap; if that leaves no time it is cancelled (system) at once. While the
   * business is suspended (13.3) it is cancelled instead: the customer isn't asked to pay it again.
   */
  depositRejected({ now, suspended = false }: { now: Date; suspended?: boolean }): 'due' | 'cancelled' {
    const d = this.dueDeposit();
    if (!d.proofAt) throw this.transitionError('booked');
    d.proofAt = null;
    if (suspended) {
      this.#depositChanged = true;
      this.move('cancelled', { kind: 'system' }, now, null, 'provider_suspended', 'provider_suspended');
      return 'cancelled';
    }
    d.dueBy = depositRetryDueBy(now, d.dueBy, d.latest);
    this.#depositChanged = true;
    if (d.dueBy <= now) {
      this.move('cancelled', { kind: 'system' }, now, null, 'auto_cancelled');
      return 'cancelled';
    }
    this.raiseDepositDue(now);
    return 'due';
  }

  /** Deposit due → Booked: the Owner or an Admin confirmed the waiting proof (billing, in the same transaction). */
  confirmDeposit({ actor, now }: { actor: BookingActor; now: Date }): void {
    const d = this.dueDeposit();
    if (!d.proofAt) throw this.transitionError('booked');
    this.requireManager(actor);
    d.paidAt = now;
    this.#depositChanged = true;
    this.move('booked', actor, now, null, null);
  }

  /** The deposit deadline job: still due with no proof waiting → Cancelled (system); false otherwise. */
  expireDeposit({ now }: { now: Date }): boolean {
    const d = this.props.deposit;
    if (this.props.status !== 'deposit_due' || !d || d.proofAt || now < d.dueBy) return false;
    this.move('cancelled', { kind: 'system' }, now, null, 'auto_cancelled');
    return true;
  }

  /** A deposit reminder job: only while due, before the deadline, with no proof waiting. */
  remindDeposit({ now }: { now: Date }): boolean {
    const d = this.props.deposit;
    if (this.props.status !== 'deposit_due' || !d || d.proofAt || now >= d.dueBy) return false;
    const p = this.props;
    this.raise({ type: 'DepositReminderDue', occurredAt: now, payload: { bookingId: p.id, orgId: p.orgId, customerId: p.customerId, amount: d.amount, dueBy: d.dueBy.toISOString() } } satisfies DepositReminderDue);
    return true;
  }

  private dueDeposit(): Deposit {
    const d = this.props.deposit;
    if (this.props.status !== 'deposit_due' || !d) throw this.transitionError('booked');
    return d;
  }

  private raiseDepositDue(now: Date) {
    const p = this.props;
    const d = p.deposit!;
    this.raise({ type: 'DepositDue', occurredAt: now, payload: { bookingId: p.id, orgId: p.orgId, customerId: p.customerId, amount: d.amount, dueBy: d.dueBy.toISOString() } } satisfies DepositDue);
  }

  /** True once after the brief (with the time, address, notes and title) changed in this unit of work: the repository writes it. */
  pullBriefWrite(): boolean {
    const changed = this.#briefChanged;
    this.#briefChanged = false;
    return changed;
  }

  /**
   * The customer replaces the whole brief while Quote requested (12.1): dates, address, budget,
   * notes, answers, files, and a custom request's name. New dates must still be more than 6 hours
   * away, and move the auto-cancel time with them.
   */
  editBrief({ actor, now, brief, time, address, notes, title }: { actor: BookingActor; now: Date; brief: QuoteBrief; time: { startsAt: Date; endsAt: Date }; address: NewBooking['address']; notes: string | null; title: string }): void {
    if (actor.kind !== 'customer' || actor.userId !== this.props.customerId) throw new ForbiddenError('Only the customer edits their request');
    if (this.props.status !== 'quote_requested' || !this.props.brief) throw new RuleViolationError('BRIEF_LOCKED', 'Only a request still waiting for its quote can be edited');
    if (time.endsAt <= time.startsAt) throw invalid('A request must end after it starts');
    if (now >= quoteDeadline(time.startsAt)) throw dateNotOffered();
    const p = this.props;
    const datesChanged = p.startsAt.getTime() !== time.startsAt.getTime() || p.endsAt.getTime() !== time.endsAt.getTime();
    Object.assign(p, {
      startsAt: time.startsAt,
      endsAt: time.endsAt,
      address: { address: address.address.trim(), details: blankToNull(address.details), lat: address.lat, lng: address.lng },
      notes: blankToNull(notes),
      serviceTitle: title.trim(),
      brief: copyBrief({ ...brief, custom: p.brief!.custom, projectName: p.brief!.custom ? brief.projectName : null }),
    });
    this.#briefChanged = true;
    this.raise({
      type: 'QuoteBriefEdited',
      occurredAt: now,
      payload: { bookingId: p.id, orgId: p.orgId, customerId: p.customerId, startsAt: p.startsAt.toISOString(), datesChanged },
    } satisfies QuoteBriefEdited);
  }

  /** When an unanswered booking auto-cancels: a Pending booking 1 hour before its start, a quote request 6 hours before its first date. */
  private answerBy(): Date {
    return this.props.type === 'quote' ? quoteDeadline(this.props.startsAt) : pendingDeadline(this.props.startsAt);
  }

  /** Waiting for the provider's first answer: Pending, or a quote request. */
  private awaitingAnswer(): boolean {
    return this.props.status === 'pending' || this.props.status === 'quote_requested';
  }

  /** The request waiting for an answer, if any. */
  reschedule(): RescheduleRequest | null {
    return this.props.reschedule ? { ...this.props.reschedule } : null;
  }

  /** Reschedule requests added or closed in this unit of work (the repository writes them with the change). */
  pullRescheduleWrites(): RescheduleRequest[] {
    const rows = this.#rescheduleWrites;
    this.#rescheduleWrites = [];
    return rows;
  }

  /** The history rows of this unit of work (the repository writes them with the change). */
  pullHistory(): StatusChange[] {
    const rows = this.#history;
    this.#history = [];
    return rows;
  }

  /** Pending → Booked by the Owner or an Admin, until the auto-cancel time (1 hour before the start). */
  confirm({ actor, now }: { actor: BookingActor; now: Date }): void {
    this.allowed('booked');
    this.requireManager(actor);
    if (now >= pendingDeadline(this.props.startsAt)) throw new RuleViolationError('CONFIRM_TOO_LATE', 'This booking is past its time to confirm');
    this.move('booked', actor, now, null, null);
  }

  /** Pending (or a quote request) → Cancelled by the Owner or an Admin, with a reason the customer sees. */
  decline({ actor, now, reason }: { actor: BookingActor; now: Date; reason: string }): void {
    if (!this.awaitingAnswer()) throw this.transitionError('cancelled');
    this.requireManager(actor);
    this.move('cancelled', actor, now, required(reason), 'declined');
  }

  /**
   * Pending or Booked → Cancelled, with a reason: by the customer (one they pick), or by the Owner
   * or an Admin once Booked (their own words; a Pending booking is declined). Locked from 2 hours
   * before the start.
   */
  cancel({ actor, now, reason }: { actor: BookingActor; now: Date; reason: CancelReason }): void {
    const { status } = this.props;
    // A quote request or a sent quote: the customer withdraws it (12.1); the provider declines a request.
    const quoteOpen = status === 'quote_requested' || status === 'quote_sent';
    if (status !== 'pending' && status !== 'booked' && status !== 'deposit_due' && !quoteOpen) throw this.transitionError('cancelled');
    // Deposit due (12.3): either side until a proof is sent; once paid, locked (12.5: the provider cancels with a refund).
    const deposit = this.props.deposit;
    if (status === 'deposit_due' && deposit?.proofAt) throw proofWaiting();
    if (status === 'booked' && deposit?.paidAt) throw new RuleViolationError('DEPOSIT_PAID', 'The deposit is paid: changes go through chat with the provider');
    let cancellation: Cancellation;
    let text: string | null;
    let reasonCode: CustomerCancelReason | null = null;
    if (actor.kind === 'customer' && actor.userId === this.props.customerId) {
      if (!('code' in reason)) throw reasonRequired();
      cancellation = 'by_customer';
      reasonCode = reason.code;
      text = reason.note?.trim() ? required(reason.note) : null;
    } else if (this.isManager(actor)) {
      if (status === 'pending' || status === 'quote_requested') throw new RuleViolationError('USE_DECLINE', 'Decline a Pending booking instead');
      if (status === 'quote_sent') throw this.transitionError('cancelled');
      if (!('text' in reason)) throw reasonRequired();
      cancellation = 'by_provider';
      text = required(reason.text);
    } else {
      throw new ForbiddenError('Not allowed to cancel this booking');
    }
    if (now.getTime() >= this.props.startsAt.getTime() - LOCK_MINUTES * 60_000) {
      throw new RuleViolationError('BOOKING_LOCKED', 'A booking cannot be cancelled within 2 hours of its start');
    }
    this.move('cancelled', actor, now, text, cancellation, reasonCode);
  }

  /**
   * A quote cancelled after its deposit (12.5): only the Owner or an Admin, while Booked (until the
   * job starts; no 2-hour lock). The customer asked: a full, partial (below the deposit) or no
   * refund; the provider asked: always the whole deposit. Returns what goes back.
   */
  cancelWithRefund({ actor, now, askedBy, refund, reason }: { actor: BookingActor; now: Date; askedBy: RefundAskedBy; refund: RefundChoice | null; reason: string }): { amount: number; deposit: number } {
    this.requireManager(actor);
    const deposit = this.props.deposit;
    if (this.props.type !== 'quote' || !deposit?.paidAt) throw new RuleViolationError('DEPOSIT_NOT_PAID', 'Only a quote with its deposit paid is cancelled with a refund', { status: this.props.status });
    if (this.props.status !== 'booked') throw this.transitionError('cancelled');
    const text = required(reason);
    const amount = askedBy === 'provider' || !refund || refund.kind === 'full' ? deposit.amount : refund.kind === 'none' ? 0 : refund.amount;
    if (amount >= deposit.amount && refund?.kind === 'partial') throw new RuleViolationError('REFUND_TOO_LARGE', 'A partial refund is less than the deposit', { deposit: deposit.amount });
    this.#refund = { amount, askedBy };
    this.move('cancelled', actor, now, text, 'by_provider');
    return { amount, deposit: deposit.amount };
  }

  /**
   * Sernus suspended the business (13.3): unconfirmed work is cancelled (system) at once, whatever the
   * time: Pending, a quote request, a sent quote, or a deposit not paid yet. A deposit whose proof waits
   * stays (money may have moved: the business still confirms or rejects it). False when nothing changes.
   */
  cancelForSuspension({ now }: { now: Date }): boolean {
    return this.cancelUnconfirmed(now, 'provider_suspended');
  }

  /** Sernus banned the customer (13.3): the same unconfirmed work is cancelled; booked work goes ahead. */
  cancelForBan({ now }: { now: Date }): boolean {
    return this.cancelUnconfirmed(now, 'customer_banned');
  }

  private cancelUnconfirmed(now: Date, code: 'provider_suspended' | 'customer_banned'): boolean {
    const { status, deposit } = this.props;
    const open = status === 'pending' || status === 'quote_requested' || status === 'quote_sent' || (status === 'deposit_due' && !deposit?.proofAt);
    if (!open) return false;
    this.move('cancelled', { kind: 'system' }, now, null, code, code);
    return true;
  }

  /** The auto-cancel job: cancels a still-Pending booking once due; false (and nothing changes) otherwise. */
  autoCancel({ now }: { now: Date }): boolean {
    if (!this.awaitingAnswer() || now < this.answerBy()) return false;
    this.move('cancelled', { kind: 'system' }, now, null, 'auto_cancelled');
    return true;
  }

  /** A reminder job: asks the provider to answer while still Pending and before the auto-cancel time; false otherwise. */
  remindPending({ now }: { now: Date }): boolean {
    const confirmBy = this.answerBy();
    if (!this.awaitingAnswer() || now >= confirmBy) return false;
    const p = this.props;
    this.raise({
      type: 'BookingPendingReminder',
      occurredAt: now,
      payload: { bookingId: p.id, orgId: p.orgId, type: p.type, startsAt: p.startsAt.toISOString(), confirmBy: confirmBy.toISOString() },
    } satisfies BookingPendingReminder);
    return true;
  }

  /** The appointment reminder job: only while Booked and before the start; false otherwise. */
  remindAppointment({ now }: { now: Date }): boolean {
    const p = this.props;
    if (p.status !== 'booked' || now >= p.startsAt) return false;
    this.raise({
      type: 'AppointmentReminderDue',
      occurredAt: now,
      payload: { bookingId: p.id, orgId: p.orgId, customerId: p.customerId, startsAt: p.startsAt.toISOString() },
    } satisfies AppointmentReminderDue);
    return true;
  }

  /** The PIC reminder job (12.4): only a quote job still Booked before its first day with nobody in charge; false otherwise. */
  remindPic({ now, hasPic }: { now: Date; hasPic: boolean }): boolean {
    const p = this.props;
    if (p.type !== 'quote' || p.status !== 'booked' || hasPic || now >= p.startsAt) return false;
    this.raise({ type: 'PicReminderDue', occurredAt: now, payload: { bookingId: p.id, orgId: p.orgId, startsAt: p.startsAt.toISOString() } } satisfies PicReminderDue);
    return true;
  }

  /** RC-01: the customer moves a Pending booking to another time until 2 hours before its start. */
  changeTime({ actor, now, time }: { actor: BookingActor; now: Date; time: BookingTime }): void {
    if (this.props.status !== 'pending') throw this.rescheduleError();
    this.requireCustomer(actor);
    if (now >= rescheduleRequestDeadline(this.props.startsAt)) throw locked();
    this.requireNewTime(time);
    this.moveTime(time, actor, now, null);
  }

  /** RC-02: the customer asks to move a Booked booking until 2 hours before its start; it keeps its time meanwhile. */
  requestReschedule({ actor, now, id, time }: { actor: BookingActor; now: Date; id: string; time: BookingTime }): void {
    if (this.props.status !== 'booked' || this.props.type !== 'standard') throw this.rescheduleError();
    this.requireCustomer(actor);
    if (now >= rescheduleRequestDeadline(this.props.startsAt)) throw locked();
    const waiting = this.props.reschedule;
    if (waiting) throw new RuleViolationError('RESCHEDULE_PENDING', 'A reschedule request already waits for an answer', { requestId: waiting.id });
    this.requireNewTime(time);
    const request: RescheduleRequest = { id, ...time, status: 'pending', requestedBy: actor.kind === 'customer' ? actor.userId : '', requestedAt: now, answerBy: rescheduleAnswerDeadline(this.props.startsAt), decidedBy: null, decidedAt: null, reason: null };
    this.props.reschedule = request;
    this.#rescheduleWrites.push({ ...request });
    const p = this.props;
    this.raise({
      type: 'RescheduleRequested',
      occurredAt: now,
      payload: { bookingId: p.id, orgId: p.orgId, customerId: p.customerId, requestId: id, startsAt: time.startsAt.toISOString(), endsAt: time.endsAt.toISOString(), allDay: time.allDay, answerBy: request.answerBy.toISOString() },
    } satisfies RescheduleRequested);
  }

  /** The customer takes back their waiting request (they may ask again while still allowed). */
  withdrawReschedule({ actor, now }: { actor: BookingActor; now: Date }): RescheduleRequest {
    const request = this.waiting();
    this.requireCustomer(actor);
    return this.closeReschedule(request, 'withdrawn', actor, now, null);
  }

  /** RC-04: the Owner or an Admin declines with a reason the customer sees; the original time stays. */
  declineReschedule({ actor, now, reason }: { actor: BookingActor; now: Date; reason: string }): RescheduleRequest {
    const request = this.answerable(actor, now);
    return this.closeReschedule(request, 'declined', actor, now, required(reason));
  }

  /**
   * RC-03: the Owner or an Admin accepts until 1 hour before the current start (RC-05a): the
   * booking moves to the requested time (the use case pins an operator free then with it).
   */
  acceptReschedule({ actor, now }: { actor: BookingActor; now: Date }): RescheduleRequest {
    const request = this.answerable(actor, now);
    const { startsAt, endsAt, allDay } = request;
    this.moveTime({ startsAt, endsAt, allDay }, actor, now, request.id);
    return this.closeReschedule(request, 'accepted', actor, now, null);
  }

  /** RC-05: the expiry job closes a request still waiting at its answer time; false (nothing changes) otherwise. */
  expireReschedule({ now, requestId }: { now: Date; requestId: string }): boolean {
    const request = this.props.reschedule;
    if (!request || request.id !== requestId || now < request.answerBy) return false;
    this.closeReschedule(request, 'expired', { kind: 'system' }, now, null);
    return true;
  }

  /**
   * Booked → On the way by the assigned member (an Owner may assign themselves), from 2 hours
   * before the start (owner decided 2026-12-18); a late start stays allowed.
   */
  startTrip({ actor, now }: { actor: BookingActor; now: Date }): void {
    this.allowed('on_the_way');
    this.requireAssigned(actor);
    const opensAt = tripOpensAt(this.props.startsAt);
    if (now < opensAt) throw new RuleViolationError('TRIP_TOO_EARLY', 'The trip can start from 2 hours before the booking', { opensAt: opensAt.toISOString() });
    this.move('on_the_way', actor, now, null, null);
  }

  /**
   * On the way → On progress by the assigned member; a quote job (12.4) goes Booked → On progress
   * (no trip) by its person in charge, from 2 hours before the first day's start (a late start stays allowed).
   */
  startWork({ actor, now }: { actor: BookingActor; now: Date }): void {
    this.allowed('on_progress');
    this.requireAssigned(actor);
    if (this.props.type === 'quote') {
      const opensAt = tripOpensAt(this.props.startsAt);
      if (now < opensAt) throw new RuleViolationError('START_TOO_EARLY', 'The job can start from 2 hours before its first day starts', { opensAt: opensAt.toISOString() });
    }
    this.move('on_progress', actor, now, null, null);
  }

  /**
   * "Customer not there" (8.3): On the way → Cancelled by the member on the job, once they have
   * arrived (`arrivedAt`, from tracking) and waited 30 minutes, never before the start + 30.
   */
  customerNotThere({ actor, now, arrivedAt, photoMediaId }: { actor: BookingActor; now: Date; arrivedAt: Date | null; photoMediaId: string }): void {
    if (this.props.status !== 'on_the_way') throw this.transitionError('cancelled');
    this.requireAssigned(actor);
    if (!arrivedAt) throw new RuleViolationError('NOT_ARRIVED', 'Not at the address yet: no location within 100 m of the pin');
    const opensAt = customerNotThereOpensAt(arrivedAt, this.props.startsAt);
    if (now < opensAt) throw new RuleViolationError('NO_SHOW_TOO_EARLY', 'Wait 30 minutes at the address first', { opensAt: opensAt.toISOString() });
    this.move('cancelled', actor, now, null, 'customer_not_there', 'customer_not_there', photoMediaId);
  }

  /** "Technician didn't come" (8.3): a standard booking still Booked 1 hour after its start → Cancelled by its customer. */
  technicianDidntCome({ actor, now }: { actor: BookingActor; now: Date }): void {
    if (this.props.type !== 'standard' || this.props.status !== 'booked') throw this.transitionError('cancelled');
    if (actor.kind !== 'customer' || actor.userId !== this.props.customerId) throw new ForbiddenError('Only the customer can report this');
    const opensAt = technicianDidntComeOpensAt(this.props.startsAt);
    if (now < opensAt) throw new RuleViolationError('NO_SHOW_TOO_EARLY', 'Available from 1 hour after the start', { opensAt: opensAt.toISOString() });
    this.move('cancelled', actor, now, null, 'technician_didnt_come', 'technician_didnt_come');
  }

  /**
   * On progress → Finished by the assigned member, the Owner or an Admin. A quote job (12.4) not
   * before its last day: `finishOpensAt` is that day's 00:00 on the provider's calendar.
   */
  finish({ actor, now, finishOpensAt }: { actor: BookingActor; now: Date; finishOpensAt?: Date }): void {
    this.allowed('finished');
    if (!this.isAssigned(actor) && !this.isManager(actor)) throw new ForbiddenError('Not allowed to finish this job');
    if (this.props.type === 'quote') {
      if (!finishOpensAt) throw new Error('A quote job needs finishOpensAt');
      if (now < finishOpensAt) throw new RuleViolationError('FINISH_TOO_EARLY', 'The job can be finished from its last day', { opensAt: finishOpensAt.toISOString() });
    }
    this.move('finished', actor, now, null, null);
  }

  /** A quote job's last day (provider's calendar) from its quote; null for a standard booking. */
  lastQuoteDay(): string | null {
    return this.props.type === 'quote' ? (this.props.quote?.schedule.at(-1)?.date ?? null) : null;
  }

  /**
   * Finished → Completed once paid: the Owner or an Admin on a transfer or QRIS proof, or the
   * member who did the job on cash (after the customer's "I paid in cash", checked by billing).
   */
  complete({ actor, now, via }: { actor: BookingActor; now: Date; via: 'proof' | 'cash' }): void {
    this.allowed('completed');
    const ok = via === 'proof' ? this.isManager(actor) : this.isAssigned(actor);
    if (!ok) throw new ForbiddenError(via === 'cash' ? 'Only the member who did the job confirms cash' : 'Only the Owner or an Admin confirms a payment proof');
    this.move('completed', actor, now, null, null);
  }

  /** Finished → Completed by Sernus on a payment case (13.1): it marked the payment received (a system move). */
  completeBySernus({ now }: { now: Date }): void {
    this.allowed('completed');
    this.move('completed', { kind: 'system' }, now, null, null);
  }

  private rescheduleError() {
    return new RuleViolationError('INVALID_TRANSITION', `A ${this.props.status} booking can’t be rescheduled`, { status: this.props.status });
  }

  private requireCustomer(actor: BookingActor) {
    if (actor.kind !== 'customer' || actor.userId !== this.props.customerId) throw new ForbiddenError('Only the customer can reschedule this booking');
  }

  private requireNewTime(time: BookingTime) {
    if (time.endsAt <= time.startsAt) throw invalid('A booking must end after it starts');
    const p = this.props;
    if (time.startsAt.getTime() === p.startsAt.getTime() && time.endsAt.getTime() === p.endsAt.getTime() && time.allDay === p.allDay) {
      throw new RuleViolationError('SAME_TIME', 'The booking is already at this time');
    }
  }

  private waiting(): RescheduleRequest {
    const request = this.props.reschedule;
    if (!request) throw new RuleViolationError('NO_RESCHEDULE_REQUEST', 'No reschedule request waits for an answer');
    return request;
  }

  /** The waiting request, for the Owner or an Admin to answer before it expires. */
  private answerable(actor: BookingActor, now: Date): RescheduleRequest {
    const request = this.waiting();
    this.requireManager(actor);
    if (now >= request.answerBy) throw new RuleViolationError('RESCHEDULE_EXPIRED', 'This reschedule request has expired; the original time stays');
    return request;
  }

  private moveTime(time: BookingTime, actor: BookingActor, now: Date, requestId: string | null) {
    const p = this.props;
    const view = (t: BookingTime) => ({ startsAt: t.startsAt.toISOString(), endsAt: t.endsAt.toISOString(), allDay: t.allDay });
    const from = view(p);
    Object.assign(p, { startsAt: time.startsAt, endsAt: time.endsAt, allDay: time.allDay });
    this.raise({
      type: 'BookingRescheduled',
      occurredAt: now,
      payload: { bookingId: p.id, orgId: p.orgId, customerId: p.customerId, status: p.status, from, to: view(time), requestId, actorKind: actor.kind, actorId: actor.kind === 'system' ? null : actor.userId },
    } satisfies BookingRescheduled);
  }

  private closeReschedule(request: RescheduleRequest, outcome: RescheduleRequestClosed['payload']['outcome'], actor: BookingActor, now: Date, reason: string | null): RescheduleRequest {
    const actorId = actor.kind === 'system' ? null : actor.userId;
    const closed: RescheduleRequest = { ...request, status: outcome, decidedBy: actorId, decidedAt: now, reason };
    this.props.reschedule = null;
    this.#rescheduleWrites.push(closed);
    const p = this.props;
    this.raise({
      type: 'RescheduleRequestClosed',
      occurredAt: now,
      payload: { bookingId: p.id, orgId: p.orgId, customerId: p.customerId, requestId: request.id, outcome, actorKind: actor.kind, actorId, actorRole: actor.kind === 'member' ? actor.role : null },
    } satisfies RescheduleRequestClosed);
    return { ...closed };
  }

  private allowed(to: BookingStatus) {
    if (!canTransition(this.props.type, this.props.status, to)) throw this.transitionError(to);
  }

  private transitionError(to: BookingStatus) {
    return new RuleViolationError('INVALID_TRANSITION', `A ${this.props.status} booking cannot become ${to}`, { status: this.props.status, to });
  }

  private ownMember(actor: BookingActor): actor is Member {
    return actor.kind === 'member' && actor.orgId === this.props.orgId;
  }

  private isManager(actor: BookingActor): boolean {
    return this.ownMember(actor) && (actor.role === 'owner' || actor.role === 'admin');
  }

  private isAssigned(actor: BookingActor): boolean {
    return this.ownMember(actor) && actor.assigned;
  }

  private requireManager(actor: BookingActor) {
    if (!this.isManager(actor)) throw new ForbiddenError('Only the Owner or an Admin of this business can do this');
  }

  private requireAssigned(actor: BookingActor) {
    if (!this.isAssigned(actor)) throw new ForbiddenError('Only the member assigned to this job can do this');
  }

  private move(to: BookingStatus, actor: BookingActor, now: Date, reason: string | null, cancellation: Cancellation | null, reasonCode: CancelCode | null = null, mediaId: string | null = null) {
    const from = this.props.status;
    // A waiting request closes with the booking leaving Booked (a cancel, or the job starting).
    if (this.props.reschedule) this.closeReschedule(this.props.reschedule, to === 'cancelled' ? 'cancelled' : 'expired', actor, now, null);
    this.props.status = to;
    this.record(from, to, actor, now, reason, cancellation, reasonCode, mediaId);
  }

  private record(
    from: BookingStatus | null,
    to: BookingStatus,
    actor: BookingActor,
    now: Date,
    reason: string | null,
    cancellation: Cancellation | null,
    reasonCode: CancelCode | null = null,
    mediaId: string | null = null,
  ) {
    const actorId = actor.kind === 'system' ? null : actor.userId;
    const actorRole = actor.kind === 'member' ? actor.role : null;
    const changeId = newId();
    this.#history.push({ id: changeId, from, to, actorKind: actor.kind, actorId, actorRole, reason, reasonCode, mediaId, at: now });
    const p = this.props;
    const refund = this.#refund;
    this.#refund = null;
    this.raise({
      type: 'BookingStatusChanged',
      occurredAt: now,
      payload: { changeId, bookingId: p.id, referenceNo: p.referenceNo, type: p.type, orgId: p.orgId, customerId: p.customerId, from, to, actorKind: actor.kind, actorId, actorRole, cancellation, ...(refund ? { refund } : {}) },
    } satisfies BookingStatusChanged);
  }
}

const blankToNull = (text: string | null | undefined): string | null => (text?.trim() ? text.trim() : null);

const locked = () => new RuleViolationError('BOOKING_LOCKED', 'A booking cannot be rescheduled within 2 hours of its start');

const proofWaiting = () => new RuleViolationError('DEPOSIT_PROOF_WAITING', 'A deposit proof is waiting for the provider');

const reasonRequired = () => new RuleViolationError('REASON_REQUIRED', `Give a reason (up to ${MAX_REASON} characters)`);

const required = (reason: string): string => {
  const text = reason.trim();
  if (text.length === 0 || text.length > MAX_REASON) throw reasonRequired();
  return text;
};
