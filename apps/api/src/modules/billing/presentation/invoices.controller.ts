import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { EditInvoiceRequest, FinishedJob, FinishJobRequest, Id, InvoiceView, SendInvoiceRequest } from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { FinishAndInvoiceUseCase, InvoicesUseCase } from '../application/invoices.js';

const view = (member: Member) => ({ userId: member.userId, orgId: member.orgId, role: member.role });

/** Finish and the final invoice (9.1): P02 Finish, P01 5 invoice, C03 5 Payment due. */
@ApiTags('billing')
@ApiBearerAuth()
@Controller()
export class InvoicesController {
  constructor(
    private readonly finishJob: FinishAndInvoiceUseCase,
    private readonly invoices: InvoicesUseCase,
  ) {}

  @ApiOperation({
    summary: 'Finish the job: On progress → Finished, drafting the final invoice',
    description:
      'The member on the job, the Owner or an Admin; at least one work photo unless the category has photos off. Without `lines` the draft is the booked service (quantity × unit price); only the Owner or an Admin sends lines. The customer sees the invoice once it is submitted. The evidence locks.',
  })
  @Post('provider/jobs/:id/finish')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Finished, with the draft invoice', standardSchema: FinishedJob })
  @ApiResponse({ status: 403, description: 'Not the member on the job (nor the Owner or an Admin), or an operator sending lines' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile (details.changedBy.name when known); reload' })
  @ApiResponse({ status: 422, description: 'INVALID_TRANSITION (details.status), EVIDENCE_REQUIRED, INVOICE_EMPTY, INVOICE_TOO_LARGE, INVALID_LINES' })
  finish(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: FinishJobRequest }) body: FinishJobRequest): Promise<FinishedJob> {
    return this.finishJob.execute(view(member), id, body);
  }

  @ApiOperation({ summary: 'A booking’s final invoice (Owner, Admins, or the member on the job)' })
  @Get('provider/bookings/:id/invoice')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'The draft or the submitted invoice', standardSchema: InvoiceView })
  @ApiResponse({ status: 404, description: 'No invoice yet, or not yours to see' })
  teamInvoice(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<InvoiceView> {
    return this.invoices.forTeam(view(member), id);
  }

  @ApiOperation({
    summary: 'Edit the draft final invoice (Owner or Admin)',
    description: 'The whole list of lines and the `version` seen; the same lines again change nothing. A submitted invoice never changes.',
  })
  @Put('provider/bookings/:id/invoice')
  @MemberRoute()
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The invoice as now', standardSchema: InvoiceView })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin edits the invoice' })
  @ApiResponse({ status: 404, description: 'No invoice for this booking in this business' })
  @ApiResponse({ status: 409, description: 'The invoice changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'INVOICE_LOCKED (submitted), INVOICE_EMPTY, INVOICE_TOO_LARGE, INVALID_LINES' })
  edit(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: EditInvoiceRequest }) body: EditInvoiceRequest): Promise<InvoiceView> {
    return this.invoices.edit(view(member), id, body);
  }

  @ApiOperation({
    summary: 'Submit the final invoice to the customer (Owner or Admin)',
    description: 'Locks it for good: the customer can pay, and the payment reminders (9.3) count from here. Confirm the total in the app first; a wrong one is reopened only by Sernus support.',
  })
  @Post('provider/bookings/:id/invoice/send')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The submitted invoice', standardSchema: InvoiceView })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin submits the invoice' })
  @ApiResponse({ status: 404, description: 'No invoice for this booking in this business' })
  @ApiResponse({ status: 409, description: 'The invoice changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'INVOICE_SENT (already submitted), INVOICE_BELOW_DEPOSIT (details.deposit: a quote’s invoice can’t be less than the deposit paid)' })
  send(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: SendInvoiceRequest }) body: SendInvoiceRequest): Promise<InvoiceView> {
    return this.invoices.send(view(member), id, body);
  }

  @ApiOperation({ summary: 'The final invoice of my booking (customers)', description: 'Once submitted; it never changes after that.' })
  @Get('bookings/:id/invoice')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'The submitted invoice', standardSchema: InvoiceView })
  @ApiResponse({ status: 404, description: 'No such booking, or no invoice submitted yet' })
  customerInvoice(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<InvoiceView> {
    return this.invoices.forCustomer(user, id);
  }
}
