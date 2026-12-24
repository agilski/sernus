import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AdminCategorySuggestion, AdminDeclineSuggestionRequest, AdminMergeSuggestionRequest, Id } from '@sernus/contracts';
import { AdminRoute, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CategorySuggestionsUseCase } from '../application/category-suggestions.js';

const NOT_FOUND = 'No such business';
const CONFLICT = 'The business changed its suggestion (or anything else) meanwhile; reload';

/** S01 Categories → "Other" suggestions (13.3): merge a business into a listed category, or decline. Both in the admin log; the team is told. */
@ApiTags('admin')
@ApiBearerAuth()
@AdminRoute()
@Controller('admin/category-suggestions')
export class AdminCategorySuggestionsController {
  constructor(private readonly suggestions: CategorySuggestionsUseCase) {}

  @ApiOperation({ summary: 'List "Other" suggestions', description: 'Businesses in Other with the category they typed, oldest business first (rejected ones left out), at most 200.' })
  @Get()
  @ApiResponse({ status: 200, description: 'The suggestions', standardSchema: AdminCategorySuggestion.array() })
  list(): Promise<AdminCategorySuggestion[]> {
    return this.suggestions.list();
  }

  @ApiOperation({
    summary: 'Move a business from Other into a listed category',
    description: 'Names the suggestion seen. To add a new category for it, create the category first. The Owner and Admins get a line and a push.',
  })
  @Post(':orgId/merge')
  @HttpCode(204)
  @Idempotent()
  @ApiResponse({ status: 204, description: 'Moved' })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NO_CATEGORY_SUGGESTION, CATEGORY_UNKNOWN, CATEGORY_HIDDEN, CATEGORY_SUGGESTION_TARGET' })
  async merge(@CurrentUser() admin: AuthUser, @Param('orgId', { schema: Id }) orgId: string, @Body({ schema: AdminMergeSuggestionRequest }) body: AdminMergeSuggestionRequest): Promise<void> {
    await this.suggestions.merge(admin, orgId, body);
  }

  @ApiOperation({ summary: 'Decline a category suggestion', description: 'A reason code; the business stays in Other and can suggest again. The Owner and Admins get a line and a push.' })
  @Post(':orgId/decline')
  @HttpCode(204)
  @Idempotent()
  @ApiResponse({ status: 204, description: 'Declined' })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'NO_CATEGORY_SUGGESTION' })
  async decline(@CurrentUser() admin: AuthUser, @Param('orgId', { schema: Id }) orgId: string, @Body({ schema: AdminDeclineSuggestionRequest }) body: AdminDeclineSuggestionRequest): Promise<void> {
    await this.suggestions.decline(admin, orgId, body);
  }
}
