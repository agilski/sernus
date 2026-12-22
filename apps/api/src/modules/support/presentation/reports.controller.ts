import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Id, OpenReportRequest, ReportRefundProofRequest, ReportReplyRequest, ReportSummary, ReportView } from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { ReportsUseCase, type ReportViewer } from '../application/reports.js';

const customer = (user: AuthUser): ReportViewer => ({ kind: 'customer', userId: user.userId });
const staff = (member: Member): ReportViewer => ({ kind: 'staff', userId: member.userId, orgId: member.orgId, role: member.role });

const OPEN_ERRORS =
  'REASON_NOT_ALLOWED (details.allowed), REPORT_OPEN (details.reportId, reference), TOO_MANY_REPORTS (details.max), REPORT_WINDOW_CLOSED (details.days), NOT_YET (details.opensAt), INVOICE_NOT_REOPENABLE, INVALID_FILE';

/** C09 Report a problem and My reports (customers). Each person sees only their own thread with Sernus. */
@ApiTags('support')
@ApiBearerAuth()
@Controller('reports')
@AccountKind('customer')
export class CustomerReportsController {
  constructor(private readonly reports: ReportsUseCase) {}

  @ApiOperation({
    summary: 'Report a problem with a booking, a chat, a provider, or from Help',
    description: 'Text and up to 5 `report_file` photos. One open report per subject; up to 3 open from Help. A booking can be reported while ongoing and up to 30 days after it ended.',
  })
  @Post()
  @Idempotent()
  @ApiResponse({ status: 201, description: 'Report sent, with its reference', standardSchema: ReportView })
  @ApiResponse({ status: 404, description: 'No such booking, chat or provider of yours' })
  @ApiResponse({ status: 422, description: OPEN_ERRORS })
  open(@CurrentUser() user: AuthUser, @Body({ schema: OpenReportRequest }) body: OpenReportRequest): Promise<ReportView> {
    return this.reports.open(customer(user), body);
  }

  @ApiOperation({ summary: 'My reports', description: 'The ones I sent, and the ones Sernus asked me about; newest first.' })
  @Get()
  @ApiResponse({ status: 200, description: 'Newest first', standardSchema: ReportSummary.array() })
  list(@CurrentUser() user: AuthUser): Promise<ReportSummary[]> {
    return this.reports.list(customer(user));
  }

  @ApiOperation({ summary: 'A report and my thread with Sernus' })
  @Get(':id')
  @ApiResponse({ status: 200, description: 'The report', standardSchema: ReportView })
  @ApiResponse({ status: 404, description: 'No such report of yours' })
  get(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<ReportView> {
    return this.reports.get(customer(user), id);
  }

  @ApiOperation({ summary: 'Reply to Sernus on a report', description: 'Text and up to 5 `report_file` photos, until it is resolved.' })
  @Post(':id/replies')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The report with the reply', standardSchema: ReportView })
  @ApiResponse({ status: 404, description: 'No such report of yours' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; send again' })
  @ApiResponse({ status: 422, description: 'REPORT_RESOLVED, NOT_ASKED, INVALID_FILE' })
  reply(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: ReportReplyRequest }) body: ReportReplyRequest): Promise<ReportView> {
    return this.reports.reply(customer(user), id, body);
  }
}

/** P11 Report a problem and Reports (provider staff): a member's own reports; the Owner and Admins see the team's and what Sernus asked the business. */
@ApiTags('support')
@ApiBearerAuth()
@Controller('provider/reports')
export class ProviderReportsController {
  constructor(private readonly reports: ReportsUseCase) {}

  @ApiOperation({
    summary: 'Report a problem with a job',
    description: 'Operators only on a job they are on; Wrong invoice only the Owner or an Admin (a sent invoice with no payment, once). Customer didn’t pay opens 5 hours after the invoice is due.',
  })
  @Post()
  @MemberRoute()
  @Idempotent()
  @ApiResponse({ status: 201, description: 'Report sent, with its reference', standardSchema: ReportView })
  @ApiResponse({ status: 403, description: 'Wrong invoice: only the Owner or an Admin' })
  @ApiResponse({ status: 404, description: 'No such job of yours' })
  @ApiResponse({ status: 422, description: OPEN_ERRORS })
  open(@CurrentMember() member: Member, @Body({ schema: OpenReportRequest }) body: OpenReportRequest): Promise<ReportView> {
    return this.reports.open(staff(member), body);
  }

  @ApiOperation({ summary: 'Our reports, and those Sernus asked us about', description: 'A member’s own; the Owner and Admins see the team’s and what Sernus asked the business.' })
  @Get()
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'Newest first', standardSchema: ReportSummary.array() })
  list(@CurrentMember() member: Member): Promise<ReportSummary[]> {
    return this.reports.list(staff(member));
  }

  @ApiOperation({ summary: 'A report and our thread with Sernus' })
  @Get(':id')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'The report', standardSchema: ReportView })
  @ApiResponse({ status: 404, description: 'No such report for you' })
  get(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<ReportView> {
    return this.reports.get(staff(member), id);
  }

  @ApiOperation({ summary: 'Reply to Sernus on a report' })
  @Post(':id/replies')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The report with the reply', standardSchema: ReportView })
  @ApiResponse({ status: 404, description: 'No such report for you' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; send again' })
  @ApiResponse({ status: 422, description: 'REPORT_RESOLVED, NOT_ASKED, INVALID_FILE' })
  reply(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: ReportReplyRequest }) body: ReportReplyRequest): Promise<ReportView> {
    return this.reports.reply(staff(member), id, body);
  }

  @ApiOperation({ summary: 'Send the refund proof Sernus asked for (Owner or Admin)', description: 'An uploaded `payment_proof` of yours; late is still allowed after a missed date until Sernus pays.' })
  @Post(':id/refund/proof')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The report, the refund recorded', standardSchema: ReportView })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin' })
  @ApiResponse({ status: 404, description: 'No such report for you' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'NO_REFUND_REQUEST, REFUND_DONE, INVALID_FILE' })
  refundProof(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: ReportRefundProofRequest }) body: ReportRefundProofRequest): Promise<ReportView> {
    return this.reports.refundProof({ userId: member.userId, orgId: member.orgId, role: member.role }, id, body);
  }
}
