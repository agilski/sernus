import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { MediaService } from '../../media/application/media.service.js';
import { REFUND_REQUEST_REPOSITORY, type RefundRequestRepository } from '../application/ports/support.ports.js';
import { roleOf, type ReportRole, type ReportViewer } from '../application/reports.js';
import type { Report } from '../domain/report.js';
import { PrismaReportRepository } from './prisma-report.repository.js';

/**
 * Who opens a report's files through /media/:id (13.1). Sernus admin always. The report's own photos:
 * the reporter (and on a cash Not received, the customer it is about). A message's photos: the side
 * whose thread it is on. A refund proof: both sides once asked.
 */
@Injectable()
export class SupportMediaRule implements OnModuleInit {
  constructor(
    private readonly media: MediaService,
    private readonly reports: PrismaReportRepository,
    @Inject(REFUND_REQUEST_REPOSITORY) private readonly refunds: RefundRequestRepository,
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
  ) {}

  onModuleInit() {
    this.media.rules.allow('report', async (viewer, reportId) => {
      if (viewer.kind === 'admin') return true;
      const found = await this.roleIn(viewer, reportId);
      return found?.role === 'reporter' || (found?.role === 'counterpart' && found.report.snapshot().reason === 'cash_not_received');
    });
    this.media.rules.allow('report_message', async (viewer, messageId) => {
      if (viewer.kind === 'admin') return true;
      const message = await this.reports.messageOf(messageId);
      return !!message && (await this.roleIn(viewer, message.reportId))?.role === message.thread;
    });
    this.media.rules.allow('report_refund', async (viewer, refundRequestId) => {
      if (viewer.kind === 'admin') return true;
      const request = await this.refunds.get(refundRequestId);
      return !!request && !!(await this.roleIn(viewer, request.snapshot().reportId));
    });
  }

  private async roleIn(viewer: AuthUser, reportId: string): Promise<{ report: Report; role: ReportRole } | null> {
    const report = await this.reports.get(reportId);
    if (!report) return null;
    let who: ReportViewer;
    if (viewer.kind === 'customer') who = { kind: 'customer', userId: viewer.userId };
    else {
      const member = await this.memberships.findActive(viewer.userId);
      if (!member) return null;
      who = { kind: 'staff', userId: viewer.userId, ...member };
    }
    const role = roleOf(report, who);
    return role ? { report, role } : null;
  }
}
