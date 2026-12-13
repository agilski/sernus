import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ScheduleSources, type BusinessSchedule } from '../../scheduling/application/ports/schedule-source.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';

/** `date` columns travel as midnight UTC; only the calendar date matters. */
const toDate = (date: string) => new Date(`${date}T00:00:00Z`);

/**
 * Tells scheduling each business's time zone, weekly hours, closed dates, approved days off and
 * the members whose time customers can book (active Operators, and the Owner and Admins with
 * Takes jobs on).
 */
@Injectable()
export class ScheduleSource implements OnModuleInit {
  constructor(
    private readonly sources: ScheduleSources,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit() {
    this.sources.use({
      schedulesOf: (orgIds) => this.schedulesOf(orgIds),
      closedDates: async (orgIds, from, to) => {
        if (orgIds.length === 0) return [];
        const rows = await this.prisma.closedDate.findMany({ where: { orgId: { in: [...orgIds] }, date: { gte: toDate(from), lte: toDate(to) } } });
        return rows.map((r) => ({ orgId: r.orgId, date: r.date.toISOString().slice(0, 10), reason: r.reason }));
      },
      daysOff: async (orgIds, from, to) => {
        if (orgIds.length === 0) return [];
        const rows = await this.prisma.dayOffDate.findMany({
          where: { orgId: { in: [...orgIds] }, date: { gte: toDate(from), lte: toDate(to) }, cancelledAt: null, request: { status: 'approved' } },
          select: { orgId: true, memberId: true, date: true },
        });
        return rows.map((r) => ({ orgId: r.orgId, memberId: r.memberId, date: r.date.toISOString().slice(0, 10) }));
      },
    });
  }

  private async schedulesOf(orgIds: readonly string[]): Promise<BusinessSchedule[]> {
    if (orgIds.length === 0) return [];
    const ids = [...orgIds];
    const [orgs, hours, members] = await Promise.all([
      this.prisma.providerOrg.findMany({ where: { id: { in: ids } }, select: { id: true, timeZone: true } }),
      this.prisma.workingHours.findMany({ where: { orgId: { in: ids } } }),
      this.prisma.providerMember.findMany({
        where: { orgId: { in: ids }, removedAt: null, OR: [{ role: 'operator' }, { takesJobs: true }] },
        select: { id: true, orgId: true },
      }),
    ]);
    return orgs.map((org) => ({
      orgId: org.id,
      timeZone: org.timeZone,
      hours: hours.filter((h) => h.orgId === org.id).map(({ weekday, opensMinute, closesMinute }) => ({ weekday, opensMinute, closesMinute })),
      jobTakers: members.filter((m) => m.orgId === org.id).map((m) => m.id),
    }));
  }
}
