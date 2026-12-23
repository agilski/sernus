import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AdminFlaggedReview, AdminReviewDecisionRequest, AdminReviewFilter, Id } from '@sernus/contracts';
import { AdminRoute, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { AdminReviewsUseCase } from '../application/admin-reviews.js';

const CONFLICT = 'The review changed meanwhile (an admin, the customer or the business); reload';
const NOT_FOUND = 'No flagged review with this id';

/** S01 Reviews: flagged reviews and Sernus's decisions (each in the admin log; both sides told). */
@ApiTags('admin')
@ApiBearerAuth()
@AdminRoute()
@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviews: AdminReviewsUseCase) {}

  @ApiOperation({ summary: 'List flagged reviews', description: 'Waiting (default, asked ones included) oldest flag first; decided newest decision first.' })
  @Get()
  @ApiResponse({ status: 200, description: 'The queue', standardSchema: AdminFlaggedReview.array() })
  list(@Query({ schema: AdminReviewFilter }) query: AdminReviewFilter): Promise<AdminFlaggedReview[]> {
    return this.reviews.list(query);
  }

  @ApiOperation({ summary: 'A flagged review with the business’s note and Sernus’s decisions' })
  @Get(':id')
  @ApiResponse({ status: 200, description: 'The review', standardSchema: AdminFlaggedReview })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  get(@Param('id', { schema: Id }) id: string): Promise<AdminFlaggedReview> {
    return this.reviews.get(id);
  }

  @ApiOperation({ summary: 'Hide a flagged review', description: 'Off the profile and out of the rating; locked for the customer. Optional note for each side.' })
  @Post(':id/hide')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Hidden', standardSchema: AdminFlaggedReview })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NO_FLAG_WAITING' })
  hide(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminReviewDecisionRequest }) body: AdminReviewDecisionRequest): Promise<AdminFlaggedReview> {
    return this.reviews.hide(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Keep a flagged review', description: 'It stays up; the business can flag it again only after the customer edits it.' })
  @Post(':id/keep')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Kept', standardSchema: AdminFlaggedReview })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NO_FLAG_WAITING' })
  keep(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminReviewDecisionRequest }) body: AdminReviewDecisionRequest): Promise<AdminFlaggedReview> {
    return this.reviews.keep(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Ask the customer to look at a flagged review', description: 'Once per flag: the customer may edit or delete it for 7 days; the flag keeps waiting for Sernus.' })
  @Post(':id/ask')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Asked', standardSchema: AdminFlaggedReview })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NO_FLAG_WAITING, ALREADY_ASKED' })
  ask(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminReviewDecisionRequest }) body: AdminReviewDecisionRequest): Promise<AdminFlaggedReview> {
    return this.reviews.ask(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Show a hidden review again', description: 'It counts toward the rating again; its flag reads as kept.' })
  @Post(':id/unhide')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Shown again', standardSchema: AdminFlaggedReview })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NOT_HIDDEN' })
  unhide(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminReviewDecisionRequest }) body: AdminReviewDecisionRequest): Promise<AdminFlaggedReview> {
    return this.reviews.unhide(admin.userId, id, body);
  }
}
