import { Injectable } from '@nestjs/common';
import { PENDING_CANCEL_BEFORE_START_MINUTES, type BookingStatus, type ProviderMemberRole } from '@sernus/contracts';
import { Prisma as PrismaNamespace, type Prisma } from '../../../generated/prisma/client.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import { newId } from '../../../shared/domain/id.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { BookingRepository } from '../application/ports/booking.repository.js';
import { Booking } from '../domain/booking.js';

type Row = Prisma.BookingGetPayload<object>;

/** Statuses that count as a service still going (the partial index bookings_one_ongoing_key). */
const ONGOING = ['quote_requested', 'quote_sent', 'deposit_due', 'pending', 'booked', 'on_the_way', 'on_progress', 'finished'] as const satisfies readonly BookingStatus[];

const isUniqueViolation = (error: unknown, index: string) =>
  error instanceof PrismaNamespace.PrismaClientKnownRequestError && error.code === 'P2002' && JSON.stringify(error.meta ?? {}).includes(index);

const toBooking = ({ scheduledAt, total, updatedAt: _updatedAt, addressText, addressDetails, addressLat, addressLng, ...r }: Row) =>
  Booking.restore({ ...r, startsAt: scheduledAt, total: Number(total), address: { address: addressText, details: addressDetails, lat: addressLat, lng: addressLng } });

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
    const { startsAt, total, address, ...b } = booking.snapshot();
    const data = {
      ...b,
      scheduledAt: startsAt,
      total: BigInt(total),
      addressText: address.address,
      addressDetails: address.details,
      addressLat: address.lat,
      addressLng: address.lng,
      updatedAt: b.submittedAt,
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
    const { id, version, status, startsAt, endsAt, allDay } = booking.snapshot();
    return this.tx.run(async () => {
      const { count } = await this.tx.client.booking.updateMany({
        where: { id, version },
        data: { status, scheduledAt: startsAt, endsAt, allDay, version: { increment: 1 }, updatedAt: new Date() },
      });
      if (count === 0) return false;
      await this.writeChange(booking);
      return true;
    });
  }

  announce(booking: Booking) {
    return this.tx.run(() => this.outbox.append(this.tx.client, booking.pullEvents()));
  }

  async get(id: string) {
    const row = await this.tx.client.booking.findUnique({ where: { id } });
    return row ? toBooking(row) : null;
  }

  async lastChange(bookingId: string) {
    const row = await this.tx.client.bookingStatusHistory.findFirst({
      where: { bookingId },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      select: { actorKind: true, actorId: true, actorRole: true, at: true },
    });
    return row ? { ...row, actorRole: row.actorRole as ProviderMemberRole | null } : null;
  }

  async ongoingFor(customerId: string, orgId: string) {
    const row = await this.tx.client.booking.findFirst({ where: { customerId, orgId, status: { in: [...ONGOING] } }, select: { id: true } });
    return row?.id ?? null;
  }

  async hasOngoing(customerId: string) {
    return (await this.tx.client.booking.count({ where: { customerId, status: { in: [...ONGOING] } } })) > 0;
  }

  async serviceInUse(serviceId: string) {
    return (await this.tx.client.booking.count({ where: { listingId: serviceId, status: { in: [...ONGOING] } } })) > 0;
  }

  async awaitingAnswer(serviceId: string, limit: number) {
    const rows = await this.tx.client.booking.findMany({ where: { listingId: serviceId, status: 'pending' }, orderBy: { submittedAt: 'asc' }, take: limit, select: { id: true } });
    return rows.map((r) => r.id);
  }

  async pendingPastDeadline(now: Date, limit: number) {
    // Auto-cancel is 1 hour before the start (pendingDeadline).
    const rows = await this.tx.client.booking.findMany({
      where: { status: 'pending', scheduledAt: { lte: new Date(now.getTime() + PENDING_CANCEL_BEFORE_START_MINUTES * 60_000) } },
      orderBy: { scheduledAt: 'asc' },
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
      await this.tx.client.bookingStatusHistory.createMany({ data: rows.map((r) => ({ id: newId(), bookingId: id, ...r })) });
    }
    await this.outbox.append(this.tx.client, booking.pullEvents());
  }
}
