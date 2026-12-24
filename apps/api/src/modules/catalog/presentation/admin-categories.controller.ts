import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AdminCategory,
  AdminCategoryOrderRequest,
  AdminCategoryVersionRequest,
  AdminCreateCategoryRequest,
  AdminUpdateCategoryRequest,
  Id,
} from '@sernus/contracts';
import { AdminRoute, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { AdminCategoriesUseCase } from '../application/admin-categories.js';

const NOT_FOUND = 'No category with this id';
const CONFLICT = 'The category changed meanwhile (or was deleted); reload';

/** S01 Categories (13.3): add, edit rules and brief questions, hide, delete an unused one, reorder. Each change in the admin log. */
@ApiTags('admin')
@ApiBearerAuth()
@AdminRoute()
@Controller('admin/categories')
export class AdminCategoriesController {
  constructor(private readonly categories: AdminCategoriesUseCase) {}

  @ApiOperation({ summary: 'List categories', description: 'Every category in display order, hidden ones too, with its version and how many businesses are in it.' })
  @Get()
  @ApiResponse({ status: 200, description: 'The categories', standardSchema: AdminCategory.array() })
  list(): Promise<AdminCategory[]> {
    return this.categories.list();
  }

  @ApiOperation({ summary: 'Add a category', description: 'Starts with the AC rules, at the end of the list before Other.' })
  @Post()
  @Idempotent()
  @ApiResponse({ status: 201, description: 'Added', standardSchema: AdminCategory })
  @ApiResponse({ status: 422, description: 'CATEGORY_SLUG_TAKEN, CATEGORY_SLUG_INVALID, CATEGORY_NAME_INVALID' })
  create(@CurrentUser() admin: AuthUser, @Body({ schema: AdminCreateCategoryRequest }) body: AdminCreateCategoryRequest): Promise<AdminCategory> {
    return this.categories.create(admin.userId, body);
  }

  @ApiOperation({ summary: 'Put the categories in a new order', description: 'Every category id once, except Other (it always stays last).' })
  @Put('order')
  @ApiResponse({ status: 200, description: 'The categories in the new order', standardSchema: AdminCategory.array() })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'CATEGORY_ORDER_INCOMPLETE' })
  reorder(@CurrentUser() admin: AuthUser, @Body({ schema: AdminCategoryOrderRequest }) body: AdminCategoryOrderRequest): Promise<AdminCategory[]> {
    return this.categories.reorder(admin.userId, body);
  }

  @ApiOperation({
    summary: 'Edit a category: name, rules and brief questions',
    description: 'The whole category with the version seen. Applies to every business in it at once; jobs already started keep their photo rule and briefs keep their questions.',
  })
  @Put(':id')
  @ApiResponse({ status: 200, description: 'Saved', standardSchema: AdminCategory })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'CATEGORY_NAME_INVALID, CATEGORY_NEEDS_SERVICE_TYPE, CATEGORY_BRIEF_FIELDS_INVALID' })
  update(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminUpdateCategoryRequest }) body: AdminUpdateCategoryRequest): Promise<AdminCategory> {
    return this.categories.update(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Hide a category', description: 'New businesses can’t pick it and customers lose its Home tile; businesses in it keep working. Never Other.' })
  @Post(':id/hide')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Hidden', standardSchema: AdminCategory })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'CATEGORY_ALREADY_HIDDEN, CATEGORY_REQUIRED' })
  hide(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminCategoryVersionRequest }) body: AdminCategoryVersionRequest): Promise<AdminCategory> {
    return this.categories.hide(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Show a hidden category again' })
  @Post(':id/show')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Shown', standardSchema: AdminCategory })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'CATEGORY_NOT_HIDDEN' })
  show(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminCategoryVersionRequest }) body: AdminCategoryVersionRequest): Promise<AdminCategory> {
    return this.categories.show(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Delete a category', description: 'Only a hidden one with no business in it; never Other.' })
  @Post(':id/delete')
  @HttpCode(204)
  @Idempotent()
  @ApiResponse({ status: 204, description: 'Deleted' })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'CATEGORY_NOT_HIDDEN, CATEGORY_IN_USE (details.businesses), CATEGORY_REQUIRED' })
  async delete(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminCategoryVersionRequest }) body: AdminCategoryVersionRequest): Promise<void> {
    await this.categories.delete(admin.userId, id, body);
  }
}
