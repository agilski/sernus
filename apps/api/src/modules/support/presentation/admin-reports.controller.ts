import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AdminPaymentAction,
  AdminRefundRequest,
  AdminReportChat,
  AdminReportFilter,
  AdminReportMessageRequest,
  AdminReportSummary,
  AdminReportVersion,
  AdminReportView,
  AdminResolveRequest,
  AdminSernusRefundRequest,
  Id,
} from '@sernus/contracts';
import { AdminRoute, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { AdminReportsUseCase } from '../application/admin-reports.js';

const CONFLICT = 'Another admin changed it first; reload';
const NOT_FOUND = 'No such report';

/** S01 Reports: the queue, a report with both threads and the chat, and Sernus's actions (each in the admin log). */
@ApiTags('admin')
@ApiBearerAuth()
@AdminRoute()
@Controller('admin/reports')
export class AdminReportsController {
  constructor(private readonly reports: AdminReportsUseCase) {}

  @ApiOperation({ summary: 'List reports', description: 'Open (default) oldest first; resolved newest first. `missed=true`: only those whose refund date passed with no proof.' })
  @Get()
  @ApiResponse({ status: 200, description: 'The queue', standardSchema: AdminReportSummary.array() })
  list(@Query({ schema: AdminReportFilter }) query: AdminReportFilter): Promise<AdminReportSummary[]> {
    return this.reports.list(query);
  }

  @ApiOperation({ summary: 'A report: both threads, the refund request and the booking’s payment' })
  @Get(':id')
  @ApiResponse({ status: 200, description: 'The report', standardSchema: AdminReportView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  get(@Param('id', { schema: Id }) id: string): Promise<AdminReportView> {
    return this.reports.get(id);
  }

  @ApiOperation({ summary: 'Read the chat between the customer and the business', description: 'The reported chat, or the booking’s; the newest 200 lines. Reading it is in the admin log.' })
  @Get(':id/chat')
  @ApiResponse({ status: 200, description: 'The chat (no thread: none)', standardSchema: AdminReportChat })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  chat(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string): Promise<AdminReportChat> {
    return this.reports.chat(admin.userId, id);
  }

  @ApiOperation({ summary: 'Pick a report up: Sernus is reviewing' })
  @Post(':id/review')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Reviewing', standardSchema: AdminReportView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'REPORT_RESOLVED' })
  review(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminReportVersion }) body: AdminReportVersion): Promise<AdminReportView> {
    return this.reports.review(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Write to the reporter or the other side', description: 'The first message to the other side asks them to act (Waiting) and lets them see the report.' })
  @Post(':id/messages')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The report with the message', standardSchema: AdminReportView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'REPORT_RESOLVED, NO_COUNTERPART, INVALID_FILE' })
  message(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminReportMessageRequest }) body: AdminReportMessageRequest): Promise<AdminReportView> {
    return this.reports.message(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Ask the provider to refund the customer by a date', description: 'Customer booking reports, once. The date is today to 30 days ahead on the provider’s calendar; reminders the day before and on the day.' })
  @Post(':id/refund-request')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Waiting for the provider', standardSchema: AdminReportView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'REPORT_RESOLVED, NO_REFUND_REQUEST, REFUND_REQUESTED, INVALID_REFUND, PAY_BY_INVALID (details.today)' })
  requestRefund(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminRefundRequest }) body: AdminRefundRequest): Promise<AdminReportView> {
    return this.reports.requestRefund(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Record that Sernus refunded the customer after a missed date', description: 'Sernus’s own `payment_proof`; the amount goes onto the provider’s next statement.' })
  @Post(':id/sernus-refund')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Paid by Sernus', standardSchema: AdminReportView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NO_REFUND_REQUEST, REFUND_NOT_MISSED, INVALID_FILE' })
  sernusRefund(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminSernusRefundRequest }) body: AdminSernusRefundRequest): Promise<AdminReportView> {
    return this.reports.sernusRefund(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Act on a payment case', description: '`ask_to_pay`: the open payment is voided and the customer pays by transfer or QRIS (no cash). `mark_received`: the payment is confirmed and the booking completed. `paymentId` is the open payment you looked at (null: none); 409 if another one is open now.' })
  @Post(':id/payment')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Done', standardSchema: AdminReportView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'REPORT_RESOLVED, NOT_PAYMENT_CASE, INVOICE_NOT_DUE, NO_OPEN_PAYMENT' })
  payment(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminPaymentAction }) body: AdminPaymentAction): Promise<AdminReportView> {
    return this.reports.payment(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Reopen the invoice of a Wrong invoice report', description: 'Back to a draft for the provider to fix and send again (once, before any payment); the customer is told.' })
  @Post(':id/reopen-invoice')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Reopened', standardSchema: AdminReportView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'REPORT_RESOLVED, NOT_WRONG_INVOICE, INVOICE_NOT_REOPENABLE' })
  reopenInvoice(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminReportVersion }) body: AdminReportVersion): Promise<AdminReportView> {
    return this.reports.reopenInvoice(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Resolve a report with a note', description: 'The reporter is told with the note; the other side too if they were asked to act.' })
  @Post(':id/resolve')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Resolved', standardSchema: AdminReportView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'REPORT_RESOLVED' })
  resolve(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminResolveRequest }) body: AdminResolveRequest): Promise<AdminReportView> {
    return this.reports.resolve(admin.userId, id, body);
  }
}
