import { Injectable } from '@nestjs/common';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { SlotHoldRepository } from '../application/ports/slot-hold.repository.js';
import { SlotHold } from '../domain/slot-hold.js';

/** Advisory lock namespace for a business's slot holds (invites use 3600001, listings 3400001). */
const HOLDS_LOCK = 5_400_001;

/** Joins the caller's unit of work (booking creation), else runs on its own. */
@Injectable()
export class PrismaSlotHoldRepository implements SlotHoldRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  async lock(orgId: string) {
    if (!this.tx.transaction) throw new Error('Lock slot holds inside a unit of work');
    await this.tx.client.$executeRaw`SELECT pg_advisory_xact_lock(${HOLDS_LOCK}::int, hashtext(${orgId}))`;
  }

  async active(orgIds: readonly string[], from: Date, to: Date) {
    if (orgIds.length === 0) return [];
    const rows = await this.tx.client.slotHold.findMany({
      where: { orgId: { in: [...orgIds] }, releasedAt: null, memberId: null, start: { lt: to }, end: { gt: from } },
      select: { id: true, orgId: true, bookingId: true, start: true, end: true, allDay: true },
    });
    return rows.map(({ id, ...r }) => ({ holdId: id, ...r }));
  }

  async assigned(orgIds: readonly string[], from: Date, to: Date) {
    if (orgIds.length === 0) return [];
    const rows = await this.tx.client.slotHold.findMany({
      where: { orgId: { in: [...orgIds] }, releasedAt: null, memberId: { not: null }, start: { lt: to }, end: { gt: from } },
      select: { orgId: true, bookingId: true, memberId: true, start: true, end: true, allDay: true },
    });
    return rows.map(({ bookingId, memberId, ...r }) => ({ jobId: bookingId, memberId: memberId!, ...r }));
  }

  async saveChange(hold: SlotHold) {
    const { id, memberId, start, end, allDay } = hold.snapshot();
    const { count } = await this.tx.client.slotHold.updateMany({ where: { id, releasedAt: null }, data: { memberId, start, end, allDay } });
    return count === 1;
  }

  async activeFor(bookingId: string) {
    const row = await this.tx.client.slotHold.findFirst({ where: { bookingId, releasedAt: null }, orderBy: { start: 'asc' } });
    return row ? SlotHold.restore(row) : null;
  }

  async allActiveFor(bookingId: string) {
    const rows = await this.tx.client.slotHold.findMany({ where: { bookingId, releasedAt: null }, orderBy: { start: 'asc' } });
    return rows.map((row) => SlotHold.restore(row));
  }

  insert(hold: SlotHold) {
    return this.tx.run(async () => {
      await this.tx.client.slotHold.create({ data: hold.snapshot() });
      await this.outbox.append(this.tx.client, hold.pullEvents());
    });
  }

  saveRelease(hold: SlotHold) {
    const { id, releasedAt, releaseReason } = hold.snapshot();
    return this.tx.run(async () => {
      const { count } = await this.tx.client.slotHold.updateMany({ where: { id, releasedAt: null }, data: { releasedAt, releaseReason } });
      if (count === 0) return false;
      await this.outbox.append(this.tx.client, hold.pullEvents());
      return true;
    });
  }
}
