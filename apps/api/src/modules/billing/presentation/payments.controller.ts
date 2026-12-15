import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CashNotReceivedRequest,
  ConfirmPaymentRequest,
  Id,
  PaidJob,
  PaymentReminded,
  PaymentScreen,
  RejectPaymentRequest,
  SubmitPaymentRequest,
} from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { PaymentsUseCase } from '../application/payments.js';

const view = (member: Member) => ({ userId: member.userId, orgId: member.orgId, role: member.role });

/** Paying the final invoice (9.2): C03 Payment and 5c–5f, P01 5b–5d, P02 5 cash. */
@ApiTags('billing')
@ApiBearerAuth()
@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsUseCase) {}

  @ApiOperation({
    summary: 'The payment screen of my booking (customers)',
    description: 'Once the invoice is submitted: the total, the methods offered, the main bank account and QR code, and my payments, newest first.',
  })
  @Get('bookings/:id/payment')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'The payment screen', standardSchema: PaymentScreen })
  @ApiResponse({ status: 404, description: 'No such booking, or no invoice submitted yet' })
  customerScreen(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<PaymentScreen> {
    return this.payments.forCustomer(user, id);
  }

  @ApiOperation({
    summary: 'Pay the final invoice: Submit proof, or I paid in cash (customers)',
    description: 'Bank transfer or QRIS with an uploaded `payment_proof`; cash (standard bookings) without one. One payment waits at a time.',
  })
  @Post('bookings/:id/payments')
  @AccountKind('customer')
  @Idempotent()
  @ApiResponse({ status: 201, description: 'The payment screen with the new payment', standardSchema: PaymentScreen })
  @ApiResponse({ status: 404, description: 'No such booking, or no invoice submitted yet' })
  @ApiResponse({ status: 409, description: 'A payment was just submitted; reload' })
  @ApiResponse({
    status: 422,
    description: 'INVOICE_NOT_DUE, PAYMENT_OPEN, PAYMENT_UNDER_REVIEW, METHOD_NOT_OFFERED (details.offered), PROOF_REQUIRED, PROOF_NOT_ALLOWED, INVALID_PROOF',
  })
  submit(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: SubmitPaymentRequest }) body: SubmitPaymentRequest): Promise<PaymentScreen> {
    return this.payments.submit(user, id, body);
  }

  @ApiOperation({ summary: 'A booking’s payments (Owner, Admins, or the member on the job)' })
  @Get('provider/bookings/:id/payment')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'The payment screen', standardSchema: PaymentScreen })
  @ApiResponse({ status: 404, description: 'No submitted invoice, or not yours to see' })
  teamScreen(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<PaymentScreen> {
    return this.payments.forTeam(view(member), id);
  }

  @ApiOperation({
    summary: 'Confirm a payment: the invoice is paid and the booking Completed',
    description: 'Confirm received (transfer or QRIS proof): the Owner or an Admin. Cash received: only the member who did the job. It can’t be undone.',
  })
  @Post('provider/bookings/:id/payment/confirm')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Completed, with the payment screen', standardSchema: PaidJob })
  @ApiResponse({ status: 403, description: 'Not yours to confirm (a proof: Owner or Admin; cash: the member on the job)' })
  @ApiResponse({ status: 404, description: 'No such payment on this booking, or not yours to see' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'PAYMENT_DECIDED (details.status), INVALID_TRANSITION' })
  confirm(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: ConfirmPaymentRequest }) body: ConfirmPaymentRequest): Promise<PaidJob> {
    return this.payments.confirm(view(member), id, body);
  }

  @ApiOperation({ summary: 'Reject a transfer or QRIS proof with a reason (Owner or Admin)', description: 'The customer sees the reason and note and can pay again.' })
  @Post('provider/bookings/:id/payment/reject')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The payment screen', standardSchema: PaymentScreen })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin rejects a proof' })
  @ApiResponse({ status: 404, description: 'No such payment on this booking, or not yours to see' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'PAYMENT_DECIDED (details.status), NOT_FOR_CASH' })
  reject(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: RejectPaymentRequest }) body: RejectPaymentRequest): Promise<PaymentScreen> {
    return this.payments.reject(view(member), id, body);
  }

  @ApiOperation({
    summary: 'Cash not received: report it to Sernus (the member who did the job)',
    description: 'The booking stays Finished, the customer is told, and Sernus follows up; no new payment until then.',
  })
  @Post('provider/bookings/:id/payment/not-received')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The payment screen', standardSchema: PaymentScreen })
  @ApiResponse({ status: 403, description: 'Only the member who did the job reports cash' })
  @ApiResponse({ status: 404, description: 'No such payment on this booking, or not yours to see' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'PAYMENT_DECIDED (details.status), ONLY_FOR_CASH' })
  cashNotReceived(
    @CurrentMember() member: Member,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: CashNotReceivedRequest }) body: CashNotReceivedRequest,
  ): Promise<PaymentScreen> {
    return this.payments.cashNotReceived(view(member), id, body);
  }

  @ApiOperation({ summary: 'Remind the customer to pay (the member on the job, Owner or Admin)', description: 'While no payment waits to be checked; at most once every 15 minutes.' })
  @Post('provider/bookings/:id/payment/remind')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'When the reminder went', standardSchema: PaymentReminded })
  @ApiResponse({ status: 404, description: 'No submitted invoice, or not yours to see' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'INVOICE_NOT_DUE, PAYMENT_OPEN, REMINDED_RECENTLY (details.nextAt)' })
  remind(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<PaymentReminded> {
    return this.payments.remind(view(member), id);
  }
}
