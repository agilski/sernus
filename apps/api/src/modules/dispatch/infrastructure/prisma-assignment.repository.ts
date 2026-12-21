import { Injectable } from '@nestjs/common';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { AssignmentRepository } from '../application/ports/dispatch.ports.js';
import { Assignment, type AssignmentEndReason, type AssignmentKind } from '../domain/assignment.js';

/** Joins the caller's unit of work (confirm, reassign, a member's removal), else runs on its own. */
@Injectable()
export class PrismaAssignmentRepository implements AssignmentRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  async activeFor(bookingId: string, kind: AssignmentKind = 'operator') {
    const row = await this.tx.client.assignment.findFirst({ where: { bookingId, kind, endedAt: null } });
    return row ? Assignment.restore(row) : null;
  }

  save(assignment: Assignment, ended: Assignment | null) {
    return this.tx.run(async () => {
      const client = this.tx.client;
      if (ended) {
        const { id, endedAt, endReason } = ended.snapshot();
        await client.assignment.updateMany({ where: { id, endedAt: null }, data: { endedAt, endReason } });
      }
      // The partial unique index (one active per booking and kind) refuses a second active one.
      await client.assignment.create({ data: assignment.snapshot() });
      await this.outbox.append(client, assignment.pullEvents());
    });
  }

  async activeOf(orgId: string, memberId: string) {
    const rows = await this.tx.client.assignment.findMany({ where: { orgId, memberId, endedAt: null }, select: { bookingId: true }, orderBy: { assignedAt: 'asc' } });
    return rows.map((r) => r.bookingId);
  }

  async operatorsOf(bookingIds: readonly string[]) {
    if (bookingIds.length === 0) return new Map<string, string>();
    const rows = await this.tx.client.assignment.findMany({
      // Operator (standard) or PIC (quote): a booking only ever has one kind.
      where: { bookingId: { in: [...bookingIds] }, OR: [{ endedAt: null }, { endReason: 'booking_ended' }] },
      orderBy: { assignedAt: 'asc' },
      select: { bookingId: true, memberId: true },
    });
    // The latest wins (one active at a time; at most one ended with the booking).
    return new Map(rows.map((r) => [r.bookingId, r.memberId] as const));
  }

  async jobsOf(orgId: string, memberId: string, since: Date) {
    const rows = await this.tx.client.assignment.findMany({
      where: { orgId, memberId, OR: [{ endedAt: null }, { endReason: 'booking_ended', endedAt: { gte: since } }] },
      select: { bookingId: true },
    });
    return [...new Set(rows.map((r) => r.bookingId))];
  }

  async endActive(bookingId: string, reason: AssignmentEndReason, now: Date) {
    const { count } = await this.tx.client.assignment.updateMany({ where: { bookingId, endedAt: null }, data: { endedAt: now, endReason: reason } });
    return count > 0;
  }
}
