import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CancelledWithRefund, CancelWithRefundRequest, Id, RecordRefundRequest, RefundView } from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { RefundsUseCase } from '../application/refunds.js';

const view = (member: Member) => ({ userId: member.userId, orgId: member.orgId, role: member.role });

/** Cancelling a quote after its deposit and the refund (12.5): P03 Cancel booking and refund, C06 9c/9d. */
@ApiTags('billing')
@ApiBearerAuth()
@Controller()
export class RefundsController {
  constructor(private readonly refunds: RefundsUseCase) {}

  @ApiOperation({
    summary: 'Cancel a quote booking after its deposit, with a refund (Owner or Admin)',
    description:
      'While Booked (until the job starts). Who asked: the customer (a full, partial below the deposit, or no refund, under the quote’s terms) or the provider (always a full refund). The reason is shown to the customer. A refund is due within 3 days.',
  })
  @Post('provider/bookings/:id/cancel-with-refund')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Cancelled, with the refund', standardSchema: CancelledWithRefund })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin' })
  @ApiResponse({ status: 404, description: 'No such booking in your business' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'DEPOSIT_NOT_PAID (details.status), REFUND_TOO_LARGE (details.deposit), INVALID_TRANSITION (details.status)' })
  cancel(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: CancelWithRefundRequest }) body: CancelWithRefundRequest): Promise<CancelledWithRefund> {
    return this.refunds.cancel(view(member), id, body);
  }

  @ApiOperation({ summary: 'The refund of my cancelled booking (customers)', description: 'None, due (by when) or refunded (with the transfer proof).' })
  @Get('bookings/:id/refund')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'The refund', standardSchema: RefundView })
  @ApiResponse({ status: 404, description: 'No refund for this booking' })
  customerRefund(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<RefundView> {
    return this.refunds.forCustomer(user, id);
  }

  @ApiOperation({ summary: 'A cancelled booking’s refund (Owner or Admin)' })
  @Get('provider/bookings/:id/refund')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'The refund', standardSchema: RefundView })
  @ApiResponse({ status: 404, description: 'No refund for this booking, or not yours to see' })
  teamRefund(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<RefundView> {
    return this.refunds.forTeam(view(member), id);
  }

  @ApiOperation({ summary: 'Record the refund with the transfer proof (Owner or Admin)', description: 'An uploaded `payment_proof` of yours. The refund is then done; late is still allowed.' })
  @Post('provider/bookings/:id/refund/proof')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The refund, refunded', standardSchema: RefundView })
  @ApiResponse({ status: 404, description: 'No refund for this booking, or not yours to record' })
  @ApiResponse({ status: 409, description: 'Recorded meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'REFUND_DONE, INVALID_PROOF' })
  record(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: RecordRefundRequest }) body: RecordRefundRequest): Promise<RefundView> {
    return this.refunds.record(view(member), id, body);
  }
}
