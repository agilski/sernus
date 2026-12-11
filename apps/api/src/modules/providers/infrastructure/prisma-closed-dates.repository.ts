import { Injectable } from '@nestjs/common';
import type { ClosedDate } from '@sernus/contracts';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { ClosedDatesRepository } from '../application/ports/closed-dates.repository.js';

/** `date` columns travel as midnight UTC; only the calendar date matters. */
const toDate = (date: string) => new Date(`${date}T00:00:00Z`);

@Injectable()
export class PrismaClosedDatesRepository implements ClosedDatesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(orgId: string, from: string): Promise<ClosedDate[]> {
    const rows = await this.prisma.closedDate.findMany({ where: { orgId, date: { gte: toDate(from) } }, orderBy: { date: 'asc' } });
    return rows.map((row) => ({ date: row.date.toISOString().slice(0, 10), reason: row.reason }));
  }

  async put(orgId: string, closed: ClosedDate): Promise<void> {
    const date = toDate(closed.date);
    await this.prisma.closedDate.upsert({ where: { orgId_date: { orgId, date } }, create: { orgId, date, reason: closed.reason }, update: { reason: closed.reason } });
  }

  async remove(orgId: string, date: string): Promise<void> {
    await this.prisma.closedDate.deleteMany({ where: { orgId, date: toDate(date) } });
  }
}
