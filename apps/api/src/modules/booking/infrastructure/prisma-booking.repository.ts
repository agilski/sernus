import { Injectable } from '@nestjs/common';
import type { ProviderMemberRole } from '@sernus/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { newId } from '../../../shared/domain/id.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { BookingRepository } from '../application/ports/booking.repository.js';
import { Booking } from '../domain/booking.js';

type Row = Prisma.BookingGetPayload<object>;

const toBooking = ({ scheduledAt, total, updatedAt: _updatedAt, ...r }: Row) => Booking.restore({ ...r, startsAt: scheduledAt, total: Number(total) });

/**
 * Bookings, their history rows and outbox events in one transaction. Joins the caller's unit of
 * work (booking creation with its slot hold), else opens its own.
 */
@Injectable()
export class PrismaBookingRepository implements BookingRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  create(booking: Booking) {
    const { startsAt, total, ...b } = booking.snapshot();
    return this.tx.run(async () => {
      await this.tx.client.booking.create({ data: { ...b, scheduledAt: startsAt, total: BigInt(total), updatedAt: b.submittedAt } });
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
