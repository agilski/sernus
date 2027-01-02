import { Inject, Injectable } from '@nestjs/common';
import {
  Id,
  reviewOpenUntil,
  type BookingCardReview,
  type BookingCancellation,
  type BookingStatus,
  type CustomerBookingCard,
  type CustomerBookingCounts,
  type CustomerBookingDetail,
  type CustomerBookingPage,
  type CustomerBookingsQuery,
  type JobEnding,
  type OperatorJobCard,
  type OperatorJobsQuery,
  type ProviderBookingCard,
  type ProviderBookingDetail,
  type ProviderBookingPage,
  type ProviderBookingsQuery,
  type RescheduleRequestView,
  type StepActor,
} from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { BOOKING_OPERATORS, type BookingOperators } from '../../../shared/application/access/booking-operators.port.js';
import { REVIEW_FACTS, type ReviewFacts } from '../../../shared/application/access/review-facts.port.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { localDate } from '../../../shared/domain/zoned-time.js';
import { confirmByOf, type Booking, type BookingProps, type RescheduleRequest, type StatusChange } from '../domain/booking.js';
import { bookedServicesView, briefView, depositView, quoteView } from './create-booking.use-case.js';
import { cancellationOf, timelineOf, type StepActorRef } from '../domain/timeline.js';
import { BOOKING_REPOSITORY, type BookingListQuery, type BookingRepository } from './ports/booking.repository.js';
import { BOOKING_PROVIDERS, BOOKING_TEAM, type BookingProviders, type BookingTeam } from './ports/booking-sources.port.js';
import { BOOKING_ACCOUNT_NAMES, type AccountNames } from './ports/booking-support.port.js';
import { completionTimes } from './reviewable-bookings.js';

type Match = BookingListQuery['match'];
const only = (...statuses: BookingStatus[]): Match => statuses.map((status) => ({ status }));

/** Deposit due waits for the customer's payment, so it sits with Finished in Payment due. */
const ACTIVE: BookingStatus[] = ['quote_requested', 'quote_sent', 'pending', 'booked', 'on_the_way', 'on_progress'];

/** My Bookings: which statuses each tab holds, and its order. */
const customerTab = (q: CustomerBookingsQuery): { match: Match; order: 'asc' | 'desc' } => {
  if (q.tab === 'active') return { match: only(...ACTIVE), order: 'asc' };
  if (q.tab === 'payment_due') return { match: only('deposit_due', 'finished'), order: 'asc' };
  const past = q.filter === 'completed' ? only('completed') : q.filter === 'cancelled' ? only('cancelled', 'expired') : only('completed', 'cancelled', 'expired');
  return { match: past, order: 'desc' };
};

/** The provider's inbox: every booking in one tab; one waiting for a reschedule answer sits in New. */
const PROVIDER_TABS: Record<ProviderBookingsQuery['tab'], { match: Match; order: 'asc' | 'desc' }> = {
  new: { match: [{ status: 'quote_requested' }, { status: 'pending' }, { status: 'booked', waiting: true }], order: 'asc' },
  scheduled: { match: [{ status: 'quote_sent' }, { status: 'booked', waiting: false }], order: 'asc' },
  active: { match: only('on_the_way', 'on_progress'), order: 'asc' },
  payment: { match: only('deposit_due', 'finished'), order: 'asc' },
  past: { match: only('completed', 'cancelled', 'expired'), order: 'desc' },
};

/** Before Booked nobody does the job yet. */
const BEFORE_BOOKED: readonly BookingStatus[] = ['quote_requested', 'quote_sent', 'deposit_due', 'pending'];

/** My jobs' Done: Finished, Completed and Cancelled from the last 30 days. */
export const DONE_DAYS = 30;
const DAY = 86_400_000;
const DONE: readonly BookingStatus[] = ['finished', 'completed', 'cancelled'];

/** Opaque page cursors: the last card's start and id. */
const encodeCursor = (b: { startsAt: Date; id: string }) => Buffer.from(`${b.startsAt.toISOString()}|${b.id}`).toString('base64url');
const decodeCursor = (cursor: string): { startsAt: Date; id: string } => {
  const [iso, id, ...rest] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const startsAt = new Date(iso ?? '');
  if (rest.length > 0 || Number.isNaN(startsAt.getTime()) || startsAt.toISOString() !== iso || !Id.safeParse(id).success) {
    throw new RuleViolationError('INVALID_CURSOR', 'This page link is not valid; load the list again');
  }
  return { startsAt, id: id! };
};

const waitingView = (r: RescheduleRequest | null) =>
  r ? { status: 'pending' as const, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(), allDay: r.allDay, answerBy: r.answerBy.toISOString() } : null;

const requestView = (r: RescheduleRequest | null): RescheduleRequestView | null =>
  r
    ? {
        id: r.id,
        status: r.status,
        startsAt: r.startsAt.toISOString(),
        endsAt: r.endsAt.toISOString(),
        allDay: r.allDay,
        requestedAt: r.requestedAt.toISOString(),
        answerBy: r.answerBy.toISOString(),
        decidedAt: r.decidedAt?.toISOString() ?? null,
        reason: r.reason,
      }
    : null;

const ENDINGS: Record<BookingCancellation, JobEnding> = {
  declined: 'cancelled_by_provider',
  by_provider: 'cancelled_by_provider',
  by_customer: 'cancelled_by_customer',
  auto_cancelled: 'auto_cancelled',
  customer_not_there: 'customer_not_there',
  technician_didnt_come: 'technician_didnt_come',
  // Only unconfirmed work is cancelled this way, so no operator had it: read as the system's cancel.
  provider_suspended: 'auto_cancelled',
  customer_banned: 'auto_cancelled',
};

/**
 * Booking reads (roadmap 6.7): My Bookings and its detail for customers, the inbox and detail for
 * the Owner and Admins, and My jobs for whoever does the job. Lists page by start then id with an
 * opaque cursor. Names come from identity, the business's from providers and the operator from
 * dispatch (through BOOKING_OPERATORS), all batched per page.
 */
@Injectable()
export class BookingReads {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(BOOKING_PROVIDERS) private readonly providers: BookingProviders,
    @Inject(BOOKING_TEAM) private readonly team: BookingTeam,
    @Inject(BOOKING_OPERATORS) private readonly operators: BookingOperators,
    @Inject(BOOKING_ACCOUNT_NAMES) private readonly names: AccountNames,
    @Inject(REVIEW_FACTS) private readonly reviews: ReviewFacts,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async customerList(user: AuthUser, q: CustomerBookingsQuery): Promise<CustomerBookingPage> {
    const { rows, nextCursor } = await this.page({ customerId: user.userId, ...customerTab(q) }, q.limit, q.cursor);
    const [businesses, endings, reviews] = await Promise.all([this.providers.summariesOf([...new Set(rows.map((b) => b.orgId))]), this.endingsOf(rows), this.reviewsOf(rows)]);
    return { items: rows.map((b) => this.customerCard(b, businesses.get(b.orgId)?.name ?? null, endings.get(b.id) ?? null, reviews.get(b.id) ?? null)), nextCursor };
  }

  /** The tab and chip counts: Active and Payment due as their lists hold them; Past's Cancelled includes Expired. */
  async customerCounts(user: AuthUser): Promise<CustomerBookingCounts> {
    const counts = await this.bookings.statusCountsOf(user.userId);
    const sum = (statuses: readonly BookingStatus[]) => statuses.reduce((n, s) => n + (counts.get(s) ?? 0), 0);
    const completed = sum(['completed']);
    const cancelled = sum(['cancelled', 'expired']);
    return { active: sum(ACTIVE), paymentDue: sum(['deposit_due', 'finished']), past: { all: completed + cancelled, completed, cancelled } };
  }

  async customerDetail(user: AuthUser, bookingId: string): Promise<CustomerBookingDetail> {
    const b = await this.load(bookingId, (p) => p.customerId === user.userId);
    const [businesses, detail, operator, reviews] = await Promise.all([this.providers.summariesOf([b.orgId]), this.detailOf(b), this.operatorsOf(b.orgId, [b.id]), this.reviewsOf([b])]);
    const shown = BEFORE_BOOKED.includes(b.status) ? null : (operator.get(b.id) ?? null);
    return {
      ...this.customerCard(b, businesses.get(b.orgId)?.name ?? null, detail.cancellation?.kind ?? null, reviews.get(b.id) ?? null),
      ...detail.fields,
      operator: shown ? { name: shown.name } : null,
    };
  }

  async providerList(member: MemberContext, q: ProviderBookingsQuery): Promise<ProviderBookingPage> {
    const { rows, nextCursor } = await this.page({ orgId: member.orgId, ...PROVIDER_TABS[q.tab] }, q.limit, q.cursor);
    const [customers, operators, endings] = await Promise.all([this.names.namesOf([...new Set(rows.map((b) => b.customerId))]), this.operatorsOf(member.orgId, rows.map((b) => b.id)), this.endingsOf(rows)]);
    return { items: rows.map((b) => this.providerCard(b, customers.get(b.customerId) ?? null, operators.get(b.id) ?? null, endings.get(b.id) ?? null)), nextCursor };
  }

  async providerDetail(member: MemberContext, bookingId: string): Promise<ProviderBookingDetail> {
    const b = await this.load(bookingId, (p) => p.orgId === member.orgId);
    const [customers, operators, detail] = await Promise.all([this.names.namesOf([b.customerId]), this.operatorsOf(b.orgId, [b.id]), this.detailOf(b)]);
    return {
      ...this.providerCard(b, customers.get(b.customerId) ?? null, operators.get(b.id) ?? null, detail.cancellation?.kind ?? null),
      ...detail.fields,
      adminFee: b.adminFee,
      adminFeeWaived: b.adminFeeWaived,
    };
  }

  async operatorJobs(member: MemberContext, q: OperatorJobsQuery): Promise<OperatorJobCard[]> {
    const memberId = await this.team.memberIdOf(member.orgId, member.userId);
    if (!memberId) return [];
    const now = this.clock.now();
    const since = new Date(now.getTime() - DONE_DAYS * DAY);
    const ids = await this.operators.jobsOf(member.orgId, memberId, since);
    if (ids.length === 0) return [];
    const done = q.tab === 'done';
    const statuses: BookingStatus[] = done ? [...DONE] : ['booked', 'on_the_way', 'on_progress'];
    const loaded = (await this.bookings.list({ orgId: member.orgId, ids, match: only(...statuses), order: done ? 'desc' : 'asc', limit: ids.length })).map((b) => b.snapshot());
    let rows: BookingProps[];
    if (done) rows = loaded.filter((b) => b.startsAt >= since);
    else {
      const timeZone = (await this.providers.summariesOf([member.orgId])).get(member.orgId)?.timeZone ?? 'Asia/Jakarta';
      const today = localDate(now, timeZone);
      const isToday = (b: BookingProps) => b.status !== 'booked' || localDate(b.startsAt, timeZone) <= today;
      rows = loaded.filter((b) => (q.tab === 'today' ? isToday(b) : !isToday(b)));
    }
    const [customers, endings] = await Promise.all([this.names.namesOf([...new Set(rows.map((b) => b.customerId))]), this.endingsOf(rows)]);
    return rows.map((b) => ({
      id: b.id,
      referenceNo: b.referenceNo,
      status: b.status,
      customer: { name: customers.get(b.customerId) ?? null },
      service: { id: b.listingId, title: b.serviceTitle },
      quantity: b.quantity,
      services: b.services.map((l) => ({ id: l.listingId, title: l.title, quantity: l.quantity, hours: l.hours })),
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      allDay: b.allDay,
      address: { address: b.address.address, details: b.address.details ?? null, lat: b.address.lat, lng: b.address.lng },
      ending: b.status === 'finished' ? 'waiting_for_payment' : b.status === 'completed' ? 'completed' : b.status === 'cancelled' ? ENDINGS[endings.get(b.id) ?? 'declined']! : null,
    }));
  }

  private async page(query: Omit<BookingListQuery, 'limit' | 'after'>, limit: number, cursor: string | undefined) {
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    const found = (await this.bookings.list({ ...query, after, limit: limit + 1 })).map((b) => b.snapshot());
    const rows = found.slice(0, limit);
    return { rows, nextCursor: found.length > limit ? encodeCursor(rows.at(-1)!) : null };
  }

  private async load(bookingId: string, mine: (b: BookingProps) => boolean): Promise<BookingProps> {
    const booking: Booking | null = await this.bookings.get(bookingId);
    const b = booking?.snapshot();
    if (!b || !mine(b)) throw new NotFoundError('Booking not found');
    return b;
  }

  /** How each cancelled booking on a page ended (one history read for the page). */
  private async endingsOf(rows: readonly BookingProps[]) {
    const cancelled = rows.filter((b) => b.status === 'cancelled').map((b) => b.id);
    const out = new Map<string, BookingCancellation>();
    if (cancelled.length === 0) return out;
    const histories = await this.bookings.histories(cancelled);
    for (const id of cancelled) {
      const last = [...(histories.get(id) ?? [])].reverse().find((r) => r.to === 'cancelled');
      const c = last ? cancellationOf(last) : null;
      if (c) out.set(id, c.kind);
    }
    return out;
  }

  /** The review line of each Completed booking (11.1): the stars given, or until when it can be reviewed. */
  private async reviewsOf(rows: readonly BookingProps[]): Promise<Map<string, BookingCardReview>> {
    const done = rows.filter((b) => b.status === 'completed').map((b) => b.id);
    if (done.length === 0) return new Map();
    const [histories, ratings] = await Promise.all([this.bookings.histories(done), this.reviews.bookingRatings(done)]);
    const completed = completionTimes(histories);
    const now = this.clock.now();
    return new Map(
      done.map((id) => {
        const rating = ratings.get(id) ?? null;
        const at = completed.get(id);
        const until = rating === null && at ? reviewOpenUntil(at) : null;
        return [id, { rating, openUntil: until && now <= until ? until.toISOString() : null }] as const;
      }),
    );
  }

  private async operatorsOf(orgId: string, bookingIds: string[]) {
    const out = new Map<string, { memberId: string; name: string | null }>();
    if (bookingIds.length === 0) return out;
    const assigned = await this.operators.operatorsOf(bookingIds);
    if (assigned.size === 0) return out;
    const members = new Map((await this.team.members(orgId)).map((m) => [m.memberId, m.name]));
    for (const [bookingId, memberId] of assigned) out.set(bookingId, { memberId, name: members.get(memberId) ?? null });
    return out;
  }

  /** The detail's own fields: timeline with names, the latest reschedule request, the cancellation. */
  private async detailOf(b: BookingProps) {
    const [histories, latest] = await Promise.all([this.bookings.histories([b.id]), this.bookings.latestReschedule(b.id)]);
    const history: StatusChange[] = histories.get(b.id) ?? [];
    const { step, steps, cancellation } = timelineOf(b.status, history, b.type);
    const people = [...new Set(history.map((r) => r.actorId).filter((x): x is string => x !== null))];
    const names = people.length > 0 ? await this.names.namesOf(people) : new Map<string, string | null>();
    const actor = (a: StepActorRef): StepActor => ({ kind: a.kind, name: a.id ? (names.get(a.id) ?? null) : null, role: a.role });
    return {
      cancellation,
      fields: {
        referenceNo: b.referenceNo,
        version: b.version,
        unitPrice: b.unitPrice,
        address: { address: b.address.address, details: b.address.details ?? null, lat: b.address.lat, lng: b.address.lng },
        notes: b.notes,
        photoMediaId: b.photoMediaId,
        submittedAt: b.submittedAt.toISOString(),
        step,
        timeline: steps.map((s) => ({ status: s.status, at: s.at?.toISOString() ?? null, by: s.actor ? actor(s.actor) : null })),
        reschedule: requestView(latest),
        brief: b.brief ? briefView(b.brief) : null,
        quote: quoteView(b),
        deposit: depositView(b),
        cancellation: cancellation ? { kind: cancellation.kind, at: cancellation.at.toISOString(), by: actor(cancellation.actor), reasonCode: cancellation.reasonCode, reason: cancellation.reason, photoMediaId: cancellation.photoMediaId } : null,
      },
    };
  }

  private card(b: BookingProps, ending: CustomerBookingCard['cancellation']) {
    return {
      id: b.id,
      type: b.type,
      status: b.status,
      service: { id: b.listingId, title: b.serviceTitle },
      quantity: b.quantity,
      services: bookedServicesView(b.services),
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      allDay: b.allDay,
      total: b.total,
      confirmBy: confirmByOf(b)?.toISOString() ?? null,
      reschedule: waitingView(b.reschedule),
      /** Only cancelled bookings have an ending. */
      cancellation: ending,
    };
  }

  private customerCard(b: BookingProps, providerName: string | null, ending: CustomerBookingCard['cancellation'], review: BookingCardReview | null): CustomerBookingCard {
    return { ...this.card(b, ending), provider: { orgId: b.orgId, name: providerName }, review };
  }

  private providerCard(b: BookingProps, customerName: string | null, operator: { memberId: string; name: string | null } | null, ending: ProviderBookingCard['cancellation']): ProviderBookingCard {
    return { ...this.card(b, ending), referenceNo: b.referenceNo, customer: { name: customerName }, operator };
  }
}
