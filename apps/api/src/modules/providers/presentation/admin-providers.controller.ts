import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AdminProviderFilter,
  AdminProviderReview,
  AdminProviderSummary,
  ChangesRequest,
  Id,
  RejectPaymentMethodRequest,
  RejectRequest,
  ReopenRequest,
  SuspendRequest,
} from '@sernus/contracts';
import { AdminRoute, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import {
  ApproveProviderUseCase,
  GetProviderReviewUseCase,
  ListProvidersUseCase,
  RejectProviderUseCase,
  ReinstateProviderUseCase,
  ReopenProviderUseCase,
  RequestChangesUseCase,
  SuspendProviderUseCase,
} from '../application/review.use-case.js';
import { ApprovePaymentMethodUseCase, RejectPaymentMethodUseCase } from '../application/payment-review.js';

const NOT_IN_REVIEW = 'NOT_IN_REVIEW: not waiting for review';
const CONFLICT = 'Another admin decided first; reload';

/** S01 Providers: the review queue and the Sernus decision. Every decision is in the admin log. */
@ApiTags('admin')
@ApiBearerAuth()
@AdminRoute()
@Controller('admin/providers')
export class AdminProvidersController {
  constructor(
    private readonly listProviders: ListProvidersUseCase,
    private readonly getReview: GetProviderReviewUseCase,
    private readonly approveProvider: ApproveProviderUseCase,
    private readonly requestChanges: RequestChangesUseCase,
    private readonly rejectProvider: RejectProviderUseCase,
    private readonly reopenProvider: ReopenProviderUseCase,
    private readonly suspendProvider: SuspendProviderUseCase,
    private readonly reinstateProvider: ReinstateProviderUseCase,
    private readonly approveMethod: ApprovePaymentMethodUseCase,
    private readonly rejectMethod: RejectPaymentMethodUseCase,
  ) {}

  @ApiOperation({ summary: 'List providers by review tab' })
  @Get()
  @ApiResponse({ status: 200, description: 'A tab (default To review: oldest submission first)', standardSchema: AdminProviderSummary.array() })
  list(@Query({ schema: AdminProviderFilter }) query: AdminProviderFilter): Promise<AdminProviderSummary[]> {
    return this.listProviders.execute(query.status);
  }

  @ApiOperation({ summary: 'Get a provider\'s review details', description: 'Profile, services, payment methods (account numbers masked to the last 4 digits), whether the KTP is in, and the review history.' })
  @Get(':id')
  @ApiResponse({ status: 200, description: 'What to check before deciding', standardSchema: AdminProviderReview })
  detail(@Param('id', { schema: Id }) id: string): Promise<AdminProviderReview> {
    return this.getReview.execute(id);
  }

  @ApiOperation({ summary: 'Approve a provider: it goes live' })
  @Post(':id/approve')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Live', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: NOT_IN_REVIEW })
  approve(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string): Promise<AdminProviderReview> {
    return this.approveProvider.execute(admin, id);
  }

  @ApiOperation({ summary: 'Ask the provider for changes', description: 'Flag the steps to fix, each with a note. The Owner sees them on the setup checklist.' })
  @Post(':id/request-changes')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Changes requested: the Owner sees the flagged steps', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: NOT_IN_REVIEW })
  changes(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: ChangesRequest }) body: ChangesRequest): Promise<AdminProviderReview> {
    return this.requestChanges.execute(admin, id, body);
  }

  @ApiOperation({ summary: 'Reject a provider', description: 'With a reason. It stays hidden and can\'t be submitted again unless support reopens it.' })
  @Post(':id/reject')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Rejected: stays hidden and can’t be submitted again', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: NOT_IN_REVIEW })
  reject(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: RejectRequest }) body: RejectRequest): Promise<AdminProviderReview> {
    return this.rejectProvider.execute(admin, id, body);
  }

  @ApiOperation({ summary: 'Reopen a rejected provider (support)', description: 'Moves it back to changes requested, with a note, so the Owner can fix and resubmit.' })
  @Post(':id/reopen')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Support reopened it: changes requested, with the note', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NOT_REJECTED: only a rejected business can be reopened' })
  reopen(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: ReopenRequest }) body: ReopenRequest): Promise<AdminProviderReview> {
    return this.reopenProvider.execute(admin, id, body);
  }

  @ApiOperation({
    summary: 'Suspend a live provider, with a reason',
    description: 'Hidden from customers, no new bookings; confirmed bookings go ahead and the team keeps working. Its Pending bookings and open quote requests are cancelled (customers told). The Owner and Admins see the reason on their banner.',
  })
  @Post(':id/suspend')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Suspended', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NOT_LIVE: only a live provider can be suspended' })
  suspend(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: SuspendRequest }) body: SuspendRequest): Promise<AdminProviderReview> {
    return this.suspendProvider.execute(admin, id, body);
  }

  @ApiOperation({ summary: 'Reinstate a suspended provider: live again' })
  @Post(':id/reinstate')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Live again', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NOT_SUSPENDED: the provider isn’t suspended' })
  reinstate(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string): Promise<AdminProviderReview> {
    return this.reinstateProvider.execute(admin, id);
  }

  @ApiOperation({ summary: 'Approve a payment method a live provider added', description: 'Customers can pay into it now; a bank account becomes main if none is.' })
  @Post(':id/payment-methods/:methodId/approve')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Approved', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 404, description: 'No such provider or payment method' })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'PAYMENT_METHOD_NOT_PENDING: already approved' })
  approvePaymentMethod(
    @CurrentUser() admin: AuthUser,
    @Param('id', { schema: Id }) id: string,
    @Param('methodId', { schema: Id }) methodId: string,
  ): Promise<AdminProviderReview> {
    return this.approveMethod.execute(admin, id, methodId);
  }

  @ApiOperation({
    summary: 'Reject a payment method a live provider added',
    description: 'It is removed. The reason goes in the team’s notification; the optional note shows only in Payment methods → Recently rejected (30 days).',
  })
  @Post(':id/payment-methods/:methodId/reject')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Rejected and removed', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 404, description: 'No such provider or payment method' })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'PAYMENT_METHOD_NOT_PENDING: already approved' })
  rejectPaymentMethod(
    @CurrentUser() admin: AuthUser,
    @Param('id', { schema: Id }) id: string,
    @Param('methodId', { schema: Id }) methodId: string,
    @Body({ schema: RejectPaymentMethodRequest }) body: RejectPaymentMethodRequest,
  ): Promise<AdminProviderReview> {
    return this.rejectMethod.execute(admin, id, methodId, body);
  }
}
