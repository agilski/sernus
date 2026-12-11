import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AdminProviderFilter,
  AdminProviderReview,
  AdminProviderSummary,
  ChangesRequest,
  Id,
  RejectRequest,
  ReopenRequest,
} from '@sernus/contracts';
import { AdminRoute, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import {
  ApproveProviderUseCase,
  GetProviderReviewUseCase,
  ListProvidersUseCase,
  RejectProviderUseCase,
  ReopenProviderUseCase,
  RequestChangesUseCase,
} from '../application/review.use-case.js';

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
  ) {}

  @Get()
  @ApiResponse({ status: 200, description: 'A tab (default To review: oldest submission first)', standardSchema: AdminProviderSummary.array() })
  list(@Query({ schema: AdminProviderFilter }) query: AdminProviderFilter): Promise<AdminProviderSummary[]> {
    return this.listProviders.execute(query.status);
  }

  @Get(':id')
  @ApiResponse({ status: 200, description: 'What to check before deciding', standardSchema: AdminProviderReview })
  detail(@Param('id', { schema: Id }) id: string): Promise<AdminProviderReview> {
    return this.getReview.execute(id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Live', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: NOT_IN_REVIEW })
  approve(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string): Promise<AdminProviderReview> {
    return this.approveProvider.execute(admin, id);
  }

  @Post(':id/request-changes')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Changes requested: the Owner sees the flagged steps', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: NOT_IN_REVIEW })
  changes(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: ChangesRequest }) body: ChangesRequest): Promise<AdminProviderReview> {
    return this.requestChanges.execute(admin, id, body);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Rejected: stays hidden and can’t be submitted again', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: NOT_IN_REVIEW })
  reject(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: RejectRequest }) body: RejectRequest): Promise<AdminProviderReview> {
    return this.rejectProvider.execute(admin, id, body);
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Support reopened it: changes requested, with the note', standardSchema: AdminProviderReview })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NOT_REJECTED: only a rejected business can be reopened' })
  reopen(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: ReopenRequest }) body: ReopenRequest): Promise<AdminProviderReview> {
    return this.reopenProvider.execute(admin, id, body);
  }
}
