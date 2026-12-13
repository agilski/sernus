import { Injectable } from '@nestjs/common';
import type { DayOffStatus } from '@sernus/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import { newId } from '../../../shared/domain/id.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { DayOffRepository } from '../application/ports/day-off.repository.js';
import { DayOffRequest } from '../domain/day-off-request.js';

type Tx = Prisma.TransactionClient;
type Row = Prisma.DayOffRequestGetPayload<{ include: { days: true } }>;

/** `date` columns travel as midnight UTC; only the calendar date matters. */
const toDate = (date: string) => new Date(`${date}T00:00:00Z`);
const fromDate = (date: Date) => date.toISOString().slice(0, 10);
/** day_off_dates_member_date_held_key: the member holds one of the dates in another request. */
const isDateTaken = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

const toRequest = (r: Row) =>
  DayOffRequest.restore({
    id: r.id,
    orgId: r.orgId,
    memberId: r.memberId,
    status: r.status,
    days: r.days.map((d) => ({ date: fromDate(d.date), cancelledAt: d.cancelledAt, cancelledBy: d.cancelledBy })).sort((a, b) => a.date.localeCompare(b.date)),
    requestedBy: r.requestedBy,
    requestedAt: r.requestedAt,
    decidedBy: r.decidedBy,
    decidedAt: r.decidedAt,
    version: r.version,
  });

@Injectable()
export class PrismaDayOffRepository implements DayOffRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxWriter,
  ) {}

  async create(request: DayOffRequest): Promise<'saved' | 'date_taken'> {
    const { days, ...p } = request.snapshot();
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.dayOffRequest.create({ data: p });
        await tx.dayOffDate.createMany({ data: days.map((d) => ({ requestId: p.id, orgId: p.orgId, memberId: p.memberId, ...d, date: toDate(d.date) })) });
        await this.writeChange(tx, request);
      });
      return 'saved';
    } catch (error) {
      if (isDateTaken(error)) return 'date_taken';
      throw error;
    }
  }

  async save(request: DayOffRequest): Promise<boolean> {
    const { id, orgId, version, status, decidedBy, decidedAt, days } = request.snapshot();
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.dayOffRequest.updateMany({ where: { id, orgId, version }, data: { status, decidedBy, decidedAt, version: { increment: 1 } } });
      if (count === 0) return false;
      // Dates are only ever cancelled, never brought back.
      for (const d of days.filter((x) => x.cancelledAt !== null)) {
        await tx.dayOffDate.updateMany({ where: { requestId: id, date: toDate(d.date), cancelledAt: null }, data: { cancelledAt: d.cancelledAt, cancelledBy: d.cancelledBy } });
      }
      await this.writeChange(tx, request);
      return true;
    });
  }

  async get(orgId: string, id: string) {
    const row = await this.prisma.dayOffRequest.findFirst({ where: { id, orgId }, include: { days: true } });
    return row ? toRequest(row) : null;
  }

  async list(orgId: string, filter: { memberIds: readonly string[]; status?: DayOffStatus }) {
    if (filter.memberIds.length === 0) return [];
    const rows = await this.prisma.dayOffRequest.findMany({
      where: { orgId, memberId: { in: [...filter.memberIds] }, ...(filter.status ? { status: filter.status } : {}) },
      include: { days: true },
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      take: 200,
    });
    return rows.map(toRequest);
  }

  async onLeave(orgId: string, date: string) {
    const rows = await this.prisma.dayOffDate.findMany({
      where: { orgId, date: toDate(date), cancelledAt: null, request: { status: 'approved' } },
      select: { memberId: true },
    });
    return rows.map((r) => r.memberId);
  }

  /** Its activity lines and events, in the save's transaction. */
  private async writeChange(tx: Tx, request: DayOffRequest) {
    const lines = request.pullActivity();
    if (lines.length > 0) {
      await tx.memberActivity.createMany({ data: lines.map((l) => ({ id: newId(), ...l, dates: l.dates.map(toDate) })) });
    }
    await this.outbox.append(tx, request.pullEvents());
  }
}
