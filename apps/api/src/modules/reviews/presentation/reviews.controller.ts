import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  EditReviewRequest,
  FlagReviewRequest,
  Id,
  MyReview,
  MyReviewState,
  PostReviewRequest,
  ProviderReview,
  ProviderReviewPage,
  ProviderReviewsQuery,
  PublicReviewPage,
  ReviewHighlights,
  ReviewReplyRequest,
} from '@sernus/contracts';
import { AccountKind, CurrentUser, Public, PublicWithUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { ReviewsUseCase } from '../application/reviews.js';

const view = (member: Member) => ({ userId: member.userId, orgId: member.orgId, role: member.role });

/** Reviews (11.1): C03 Leave a review, C02 See all reviews, P11 Reviews (reply, flag). */
@ApiTags('reviews')
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsUseCase) {}

  // Customer

  @ApiOperation({ summary: 'My review of a booking, or until when I can leave one (customers)' })
  @Get('bookings/:id/review')
  @AccountKind('customer')
  @ApiBearerAuth()
  @ApiResponse({ status: 200, description: 'The review, or `openUntil` (null: not open)', standardSchema: MyReviewState })
  @ApiResponse({ status: 404, description: 'No such booking of yours' })
  mine(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<MyReviewState> {
    return this.reviews.mine(user, id);
  }

  @ApiOperation({
    summary: 'Review a Completed booking: stars and an optional comment (customers)',
    description: 'Once the booking is Completed (paid) and for 30 days after; one per booking. Editable or deletable for 1 day.',
  })
  @Post('bookings/:id/review')
  @AccountKind('customer')
  @ApiBearerAuth()
  @Idempotent()
  @ApiResponse({ status: 201, description: 'Posted', standardSchema: MyReview })
  @ApiResponse({ status: 404, description: 'No such booking of yours' })
  @ApiResponse({ status: 422, description: 'REVIEW_NOT_OPEN (not paid yet), REVIEW_WINDOW_CLOSED (past 30 days), REVIEW_EXISTS' })
  post(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: PostReviewRequest }) body: PostReviewRequest): Promise<MyReview> {
    return this.reviews.post(user, id, body);
  }

  @ApiOperation({ summary: 'Edit my review within 1 day of posting (customers)', description: 'Shows "Edited"; the provider’s reply stays.' })
  @Patch('bookings/:id/review')
  @AccountKind('customer')
  @ApiBearerAuth()
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The review as now', standardSchema: MyReview })
  @ApiResponse({ status: 404, description: 'No review of this booking of yours' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'REVIEW_LOCKED (past 1 day), REVIEW_HIDDEN' })
  edit(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: EditReviewRequest }) body: EditReviewRequest): Promise<MyReview> {
    return this.reviews.edit(user, id, body);
  }

  @ApiOperation({ summary: 'Delete my review within 1 day of posting (customers)', description: 'Its reply goes too; the booking can be reviewed again while its 30 days last.' })
  @Delete('bookings/:id/review')
  @AccountKind('customer')
  @ApiBearerAuth()
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Deleted' })
  @ApiResponse({ status: 404, description: 'No review of this booking of yours' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'REVIEW_LOCKED (past 1 day), REVIEW_HIDDEN' })
  async remove(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<void> {
    await this.reviews.remove(user, id);
  }

  // Anyone

  @ApiOperation({
    summary: 'What customers say on Home: three real reviews, or none',
    description: 'The newest 4–5 star review with a comment of each live business (none Sernus hid or is still deciding), three businesses; an empty list while fewer have one.',
  })
  @Get('reviews/highlights')
  @Public()
  @ApiResponse({ status: 200, description: 'Three reviews, or an empty list', standardSchema: ReviewHighlights })
  highlights(): Promise<ReviewHighlights> {
    return this.reviews.highlights();
  }

  @ApiOperation({ summary: 'See all reviews of a live provider', description: 'Newest first, 20 a page; star filter All, 5, 4, 3 and below. The summary and breakdown leave out reviews Sernus hid.' })
  @Get('providers/:id/reviews')
  @PublicWithUser()
  @ApiResponse({ status: 200, description: 'A page of reviews with the summary', standardSchema: PublicReviewPage })
  @ApiResponse({ status: 404, description: 'No such live provider' })
  @ApiResponse({ status: 422, description: 'INVALID_CURSOR' })
  publicList(@Param('id', { schema: Id }) id: string, @Query({ schema: ProviderReviewsQuery }) query: ProviderReviewsQuery): Promise<PublicReviewPage> {
    return this.reviews.publicList(id, query);
  }

  // Provider team

  @ApiOperation({ summary: 'The business’s reviews (every member reads; Owner and Admins answer)', description: 'Hidden reviews too, with the latest flag and what the reader may still do.' })
  @Get('provider/reviews')
  @MemberRoute()
  @ApiBearerAuth()
  @ApiResponse({ status: 200, description: 'A page of reviews with the summary', standardSchema: ProviderReviewPage })
  @ApiResponse({ status: 422, description: 'INVALID_CURSOR' })
  teamList(@CurrentMember() member: Member, @Query({ schema: ProviderReviewsQuery }) query: ProviderReviewsQuery): Promise<ProviderReviewPage> {
    return this.reviews.teamList(view(member), query);
  }

  @ApiOperation({ summary: 'Post the one public reply (Owner or Admin)', description: 'Editable or deletable for 1 day; a deleted reply can be written again. The customer is told.' })
  @Post('provider/reviews/:id/reply')
  @MemberRoute()
  @ApiBearerAuth()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The review with its reply', standardSchema: ProviderReview })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin replies' })
  @ApiResponse({ status: 404, description: 'No such review in this business' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'REPLY_EXISTS, REVIEW_HIDDEN' })
  reply(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: ReviewReplyRequest }) body: ReviewReplyRequest): Promise<ProviderReview> {
    return this.reviews.reply(view(member), id, body);
  }

  @ApiOperation({ summary: 'Edit the reply within 1 day of writing it (Owner or Admin)' })
  @Put('provider/reviews/:id/reply')
  @MemberRoute()
  @ApiBearerAuth()
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The review with its reply', standardSchema: ProviderReview })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin replies' })
  @ApiResponse({ status: 404, description: 'No such review in this business' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'NO_REPLY, REPLY_LOCKED (past 1 day)' })
  editReply(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: ReviewReplyRequest }) body: ReviewReplyRequest): Promise<ProviderReview> {
    return this.reviews.editReply(view(member), id, body);
  }

  @ApiOperation({ summary: 'Delete the reply within 1 day of writing it (Owner or Admin)' })
  @Delete('provider/reviews/:id/reply')
  @MemberRoute()
  @ApiBearerAuth()
  @ApiResponse({ status: 200, description: 'The review without a reply', standardSchema: ProviderReview })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin replies' })
  @ApiResponse({ status: 404, description: 'No such review in this business' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'NO_REPLY, REPLY_LOCKED (past 1 day)' })
  deleteReply(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<ProviderReview> {
    return this.reviews.deleteReply(view(member), id);
  }

  @ApiOperation({
    summary: 'Flag a review for Sernus (Owner or Admin)',
    description: 'It stays visible until Sernus decides; the customer sees nothing meanwhile. Once Sernus kept it, it can be flagged again only after the customer edits it.',
  })
  @Post('provider/reviews/:id/flag')
  @MemberRoute()
  @ApiBearerAuth()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The review with its flag', standardSchema: ProviderReview })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin flags' })
  @ApiResponse({ status: 404, description: 'No such review in this business' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'FLAG_WAITING, REVIEW_KEPT, REVIEW_HIDDEN' })
  flag(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: FlagReviewRequest }) body: FlagReviewRequest): Promise<ProviderReview> {
    return this.reviews.flag(view(member), id, body);
  }
}
