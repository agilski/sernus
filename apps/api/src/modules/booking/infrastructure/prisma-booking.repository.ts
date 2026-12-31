import { Injectable } from '@nestjs/common';
import { ONGOING_STATUSES, PENDING_CANCEL_BEFORE_START_MINUTES, QUOTE_CANCEL_BEFORE_START_MINUTES, type BookingStatus, type ProviderMemberRole } from '@sernus/contracts';
import { Prisma as PrismaNamespace, type Prisma } from '../../../generated/prisma/client.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { BookingChangesQuery, BookingListQuery, BookingRepository } from '../application/ports/booking.repository.js';
import { Booking, type CancelCode, type Quote, type QuoteBrief, type RescheduleRequest, type StatusChange } from '../domain/booking.js';

const WITH_WAITING = {
  reschedules: { where: { status: 'pending' }, take: 1 },
  brief: true,
  quotes: { orderBy: { revision: 'desc' }, take: 1 },
  services: { orderBy: { position: 'asc' } },
} as const;
type Row = Prisma.BookingGetPayload<{ include: typeof WITH_WAITING }>;
type RequestRow = Prisma.RescheduleRequestGetPayload<object>;
type BriefRow = Prisma.QuoteBriefGetPayload<object>;
type QuoteRow = Prisma.QuoteGetPayload<object>;

const toQuote = (q: QuoteRow): Quote => ({
  revision: q.revision,
  lines: q.lines as Quote['lines'],
  schedule: q.schedule as Quote['schedule'],
  deposit: q.depositPercent === null ? null : { percent: q.depositPercent },
  terms: { template: q.termsTemplate, body: q.termsBody },
  expiresAt: q.expiresAt,
  sentAt: q.sentAt,
  sentBy: q.sentBy,
});

const toDay = (date: string) => new Date(`${date}T00:00:00Z`);
const fromDay = (d: Date) => d.toISOString().slice(0, 10);

const toBrief = (b: BriefRow): QuoteBrief => ({
  custom: b.custom,
  projectName: b.projectName,
  startDate: fromDay(b.startDate),
  days: b.days,
  budget: b.budgetMin === null && b.budgetMax === null ? null : { min: b.budgetMin, max: b.budgetMax },
  questions: b.questions as QuoteBrief['questions'],
  answers: b.answers as QuoteBrief['answers'],
  fileIds: b.fileIds,
});

const briefData = (b: QuoteBrief) => ({
  custom: b.custom,
  projectName: b.projectName,
  startDate: toDay(b.startDate),
  days: b.days,
  budgetMin: b.budget?.min ?? null,
  budgetMax: b.budget?.max ?? null,
  questions: b.questions,
  answers: b.answers,
  fileIds: b.fileIds,
});

/** Bookings with this service: a quote's requested one, or any line of a Book Now booking (15.3). */
const usesService = (serviceId: string) => ({ AND: [{ OR: [{ listingId: serviceId }, { services: { some: { listingId: serviceId } } }] }] });

/** Statuses that count as a service still going (the partial index bookings_one_ongoing_key). */
const ONGOING = ONGOING_STATUSES;

const isUniqueViolation = (error: unknown, index: string) =>
  error instanceof PrismaNamespace.PrismaClientKnownRequestError && error.code === 'P2002' && JSON.stringify(error.meta ?? {}).includes(index);

const toRequest = ({ bookingId: _bookingId, status, ...r }: RequestRow): RescheduleRequest => ({ ...r, status: status as RescheduleRequest['status'] });

const toBooking = ({ scheduledAt, total, updatedAt: _updatedAt, addressText, addressDetails, addressLat, addressLng, reschedules, brief, quotes, services, depositAmount, depositDueBy, depositLatest, depositProofAt, depositPaidAt, photosRequired: _photosRequired, ...r }: Row) =>
  Booking.restore({
    ...r,
    startsAt: scheduledAt,
    total: Number(total),
    services: services.map(({ listingId, title, quantity, unitPrice, hours }) => ({ listingId, title, quantity, unitPrice, hours })),
    address: { address: addressText, details: addressDetails, lat: addressLat, lng: addressLng },
    reschedule: reschedules[0] ? toRequest(reschedules[0]) : null,
    brief: brief ? toBrief(brief) : null,
    quote: quotes[0] ? toQuote(quotes[0]) : null,
    deposit: depositAmount !== null && depositDueBy && depositLatest ? { amount: depositAmount, dueBy: depositDueBy, latest: depositLatest, proofAt: depositProofAt, paidAt: depositPaidAt } : null,
  });

/**
 * Bookings, their history rows and outbox events in one transaction. Joins the caller's unit of
 * work (booking creation with its slot hold), else opens its own.
 */
@Injectable()
export class PrismaBookingRepository implements BookingRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
    private readonly prisma: PrismaService,
  ) {}

  create(booking: Booking) {
    booking.pullBriefWrite();
    booking.pullQuoteWrite();
    booking.pullDepositWrite();
    const { startsAt, total, address, reschedule: _reschedule, brief, quote: _quote, deposit: _deposit, services, ...b } = booking.snapshot();
    const data = {
      ...b,
      scheduledAt: startsAt,
      total: BigInt(total),
      addressText: address.address,
      addressDetails: address.details,
      addressLat: address.lat,
      addressLng: address.lng,
      updatedAt: b.submittedAt,
      ...(brief && { brief: { create: briefData(brief) } }),
      ...(services.length > 0 && { services: { create: services.map((l, position) => ({ ...l, position })) } }),
    };
    return this.tx.run(async () => {
      try {
        await this.tx.client.booking.create({ data });
      } catch (error) {
        // bookings_one_ongoing_key: another booking of this customer and business got in first.
        if (isUniqueViolation(error, 'bookings_one_ongoing_key')) {
          throw new RuleViolationError('ONGOING_SERVICE', 'You already have a service going with this provider', {
            bookingId: await this.ongoingAfterRollback(b.customerId, b.orgId),
          });
        }
        throw error;
      }
      await this.writeChange(booking);
    });
  }

  save(booking: Booking) {
    const { id, version, status, startsAt, endsAt, allDay, address, notes, serviceTitle, brief, quote, quantity, unitPrice, total, deposit } = booking.snapshot();
    // 12.3 an accepted quote's deposit: its deadline, a waiting proof, paid.
    const depositData =
      booking.pullDepositWrite() && deposit
        ? { depositAmount: deposit.amount, depositDueBy: deposit.dueBy, depositLatest: deposit.latest, depositProofAt: deposit.proofAt, depositPaidAt: deposit.paidAt }
        : {};
    // 12.2 a sent quote (or revision) adds its row and sets the booking's price (one unit of the quote's total).
    const quoteSent = booking.pullQuoteWrite() && quote !== null;
    const priced = quoteSent ? { quantity, unitPrice, total: BigInt(total) } : {};
    // 12.1 an edited brief also rewrites the address, notes and title (a custom request's project name).
    const briefWritten = booking.pullBriefWrite() && brief !== null;
    const edited = briefWritten ? { addressText: address.address, addressDetails: address.details, addressLat: address.lat, addressLng: address.lng, notes, serviceTitle } : {};
    return this.tx.run(async () => {
      const { count } = await this.tx.client.booking.updateMany({
        where: { id, version },
        data: { status, scheduledAt: startsAt, endsAt, allDay, ...edited, ...priced, ...depositData, version: { increment: 1 }, updatedAt: new Date() },
      });
      if (count === 0) return false;
      if (briefWritten) await this.tx.client.quoteBrief.update({ where: { bookingId: id }, data: briefData(brief) });
      if (quoteSent) {
        await this.tx.client.quote.create({
          data: {
            bookingId: id,
            revision: quote.revision,
            lines: quote.lines,
            schedule: quote.schedule,
            depositPercent: quote.deposit?.percent ?? null,
            termsTemplate: quote.terms.template,
            termsBody: quote.terms.body,
            expiresAt: quote.expiresAt,
            sentAt: quote.sentAt,
            sentBy: quote.sentBy,
          },
        });
      }
      await this.writeChange(booking);
      return true;
    });
  }

  announce(booking: Booking) {
    return this.tx.run(() => this.outbox.append(this.tx.client, booking.pullEvents()));
  }

  async get(id: string) {
    const row = await this.tx.client.booking.findUnique({ where: { id }, include: WITH_WAITING });
    return row ? toBooking(row) : null;
  }

  async list(q: BookingListQuery) {
    if (q.ids?.length === 0 || q.match.length === 0) return [];
    const waiting = { status: 'pending' };
    const after = q.after && (q.order === 'asc' ? 'gt' : 'lt');
    const rows = await this.tx.client.booking.findMany({
      where: {
        ...(q.customerId !== undefined && { customerId: q.customerId }),
        ...(q.orgId !== undefined && { orgId: q.orgId }),
        ...(q.ids && { id: { in: [...q.ids] } }),
        AND: [
          { OR: q.match.map((m) => ({ status: m.status, ...(m.waiting !== undefined && { reschedules: m.waiting ? { some: waiting } : { none: waiting } }) })) },
          ...(q.after && after ? [{ OR: [{ scheduledAt: { [after]: q.after.startsAt } }, { scheduledAt: q.after.startsAt, id: { [after]: q.after.id } }] }] : []),
        ],
      },
      orderBy: [{ scheduledAt: q.order }, { id: q.order }],
      take: q.limit,
      include: WITH_WAITING,
    });
    return rows.map(toBooking);
  }

  async histories(bookingIds: readonly string[]) {
    const out = new Map<string, StatusChange[]>(bookingIds.map((id) => [id, []]));
    if (bookingIds.length === 0) return out;
    const rows = await this.tx.client.bookingStatusHistory.findMany({ where: { bookingId: { in: [...bookingIds] } }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    for (const { id, bookingId, from, to, actorKind, actorId, actorRole, reason, reasonCode, mediaId, at } of rows) {
      out.get(bookingId)?.push({ id, from, to, actorKind, actorId, actorRole: actorRole as ProviderMemberRole | null, reason, reasonCode: reasonCode as CancelCode | null, mediaId, at });
    }
    return out;
  }

  async changeOf(changeId: string) {
    const row = await this.tx.client.bookingStatusHistory.findUnique({ where: { id: changeId }, select: { at: true, booking: { select: { id: true, customerId: true, orgId: true } } } });
    return row ? { bookingId: row.booking.id, customerId: row.booking.customerId, orgId: row.booking.orgId, at: row.at } : null;
  }

  async changesAfter(q: BookingChangesQuery) {
    if (q.bookingIds?.length === 0) return [];
    const rows = await this.tx.client.bookingStatusHistory.findMany({
      where: {
        OR: [{ at: { gt: q.after.at } }, { at: q.after.at, id: { gt: q.after.id } }],
        booking: {
          ...(q.customerId !== undefined && { customerId: q.customerId }),
          ...(q.orgId !== undefined && { orgId: q.orgId }),
          ...(q.bookingIds && { id: { in: [...q.bookingIds] } }),
        },
      },
      orderBy: [{ at: 'asc' }, { id: 'asc' }],
      take: q.limit,
    });
    return rows.map(({ id, bookingId, from, to, actorKind, actorId, actorRole, reason, reasonCode, mediaId, at }) => ({
      id,
      bookingId,
      from,
      to,
      actorKind,
      actorId,
      actorRole: actorRole as ProviderMemberRole | null,
      reason,
      reasonCode: reasonCode as CancelCode | null,
      mediaId,
      at,
    }));
  }

  async latestReschedule(bookingId: string) {
    const row = await this.tx.client.rescheduleRequest.findFirst({ where: { bookingId }, orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }] });
    return row ? toRequest(row) : null;
  }

  async lastChange(bookingId: string) {
    const [row, request] = await Promise.all([
      this.tx.client.bookingStatusHistory.findFirst({
        where: { bookingId },
        orderBy: [{ at: 'desc' }, { id: 'desc' }],
        select: { actorKind: true, actorId: true, actorRole: true, at: true },
      }),
      // Reschedule steps write no history row; requests follow one another, so the latest holds the latest step.
      this.tx.client.rescheduleRequest.findFirst({ where: { bookingId }, orderBy: { requestedAt: 'desc' } }),
    ]);
    const status = row ? { ...row, actorRole: row.actorRole as ProviderMemberRole | null } : null;
    if (!request) return status;
    const at = request.decidedAt ?? request.requestedAt;
    if (status && status.at >= at) return status;
    const actorId = request.decidedAt ? request.decidedBy : request.requestedBy;
    const actorKind = actorId === null ? ('system' as const) : actorId === request.requestedBy ? ('customer' as const) : ('member' as const);
    return { actorKind, actorId, actorRole: null, at };
  }

  async ongoingFor(customerId: string, orgId: string) {
    const row = await this.tx.client.booking.findFirst({ where: { customerId, orgId, status: { in: [...ONGOING] } }, select: { id: true } });
    return row?.id ?? null;
  }

  async hasOngoing(customerId: string) {
    return (await this.tx.client.booking.count({ where: { customerId, status: { in: [...ONGOING] } } })) > 0;
  }

  async statusCountsOf(customerId: string) {
    const rows = await this.tx.client.booking.groupBy({ by: ['status'], where: { customerId }, _count: { _all: true } });
    return new Map(rows.map((r) => [r.status as BookingStatus, r._count._all]));
  }

  async completedCountOf(orgId: string) {
    return this.tx.client.booking.count({ where: { orgId, status: 'completed' } });
  }

  async serviceInUse(serviceId: string) {
    return (await this.tx.client.booking.count({ where: { ...usesService(serviceId), status: { in: [...ONGOING] } } })) > 0;
  }

  async awaitingAnswer(serviceId: string, limit: number) {
    // Pending bookings, quote requests with no quote yet (12.1), and Booked ones with a reschedule request waiting (6.6).
    const rows = await this.tx.client.booking.findMany({
      where: { ...usesService(serviceId), OR: [{ status: 'pending' }, { status: 'quote_requested' }, { status: 'booked', reschedules: { some: { status: 'pending' } } }] },
      orderBy: { submittedAt: 'asc' },
      take: limit,
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async unconfirmedOfCustomer(customerId: string) {
    const rows = await this.tx.client.booking.findMany({
      where: { customerId, status: { in: ['pending', 'quote_requested', 'quote_sent', 'deposit_due'] } },
      orderBy: { submittedAt: 'asc' },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async unconfirmedOf(orgId: string) {
    const rows = await this.tx.client.booking.findMany({
      where: { orgId, status: { in: ['pending', 'quote_requested', 'quote_sent', 'deposit_due'] } },
      orderBy: { submittedAt: 'asc' },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async reschedulesPastAnswer(now: Date, limit: number) {
    const rows = await this.tx.client.rescheduleRequest.findMany({
      where: { status: 'pending', answerBy: { lte: now } },
      orderBy: { answerBy: 'asc' },
      take: limit,
      select: { id: true, bookingId: true },
    });
    return rows.map((r) => ({ bookingId: r.bookingId, requestId: r.id }));
  }

  async pendingPastDeadline(now: Date, limit: number) {
    // Auto-cancel is 1 hour before the start (pendingDeadline); a quote request's 6 hours before its first date (quoteDeadline).
    const within = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
    const rows = await this.tx.client.booking.findMany({
      where: {
        OR: [
          { status: 'pending', scheduledAt: { lte: within(PENDING_CANCEL_BEFORE_START_MINUTES) } },
          { status: 'quote_requested', scheduledAt: { lte: within(QUOTE_CANCEL_BEFORE_START_MINUTES) } },
        ],
      },
      orderBy: { scheduledAt: 'asc' },
      take: limit,
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async quotesPastExpiry(now: Date, limit: number) {
    // The latest revision's expiry only: an older revision's passing doesn't count.
    const rows = await this.tx.client.$queryRaw<{ id: string }[]>`
      SELECT b.id FROM booking.bookings b
      JOIN LATERAL (SELECT q.expires_at FROM booking.quotes q WHERE q.booking_id = b.id ORDER BY q.revision DESC LIMIT 1) latest ON true
      WHERE b.status = 'quote_sent' AND latest.expires_at <= ${now}
      ORDER BY latest.expires_at
      LIMIT ${limit}`;
    return rows.map((r) => r.id);
  }

  async depositsPastDue(now: Date, limit: number) {
    const rows = await this.tx.client.booking.findMany({
      where: { status: 'deposit_due', depositProofAt: null, depositDueBy: { lte: now } },
      orderBy: { depositDueBy: 'asc' },
      take: limit,
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  /** The failed insert aborted the transaction, so the existing booking is read outside it. */
  private async ongoingAfterRollback(customerId: string, orgId: string) {
    const row = await this.prisma.booking.findFirst({ where: { customerId, orgId, status: { in: [...ONGOING] } }, select: { id: true } });
    return row?.id ?? null;
  }

  /** The history rows and events of this change, in the same transaction. */
  private async writeChange(booking: Booking) {
    const { id } = booking.snapshot();
    const rows = booking.pullHistory();
    if (rows.length > 0) {
      await this.tx.client.bookingStatusHistory.createMany({ data: rows.map((r) => ({ bookingId: id, ...r })) });
    }
    for (const { id: requestId, ...request } of booking.pullRescheduleWrites()) {
      await this.tx.client.rescheduleRequest.upsert({
        where: { id: requestId },
        create: { id: requestId, bookingId: id, ...request },
        update: { status: request.status, decidedBy: request.decidedBy, decidedAt: request.decidedAt, reason: request.reason },
      });
    }
    await this.outbox.append(this.tx.client, booking.pullEvents());
  }
}
