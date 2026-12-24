import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AdminArea, AdminAreaOrderRequest, AdminAreaVersionRequest, AdminRenameAreaRequest, Id } from '@sernus/contracts';
import { AdminRoute, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { AdminAreasUseCase } from '../application/admin-areas.js';

const NOT_FOUND = 'No area with this id';
const CONFLICT = 'The area changed meanwhile; reload';

/** S01 Areas (13.3): rename, reorder, hide and show, go live once the boundary is loaded. New cities come by migration. */
@ApiTags('admin')
@ApiBearerAuth()
@AdminRoute()
@Controller('admin/areas')
export class AdminAreasController {
  constructor(private readonly areas: AdminAreasUseCase) {}

  @ApiOperation({ summary: 'List areas', description: 'Every area in display order, hidden ones too, with whether its boundary is loaded, its version and how many businesses serve it.' })
  @Get()
  @ApiResponse({ status: 200, description: 'The areas', standardSchema: AdminArea.array() })
  list(): Promise<AdminArea[]> {
    return this.areas.list();
  }

  @ApiOperation({ summary: 'Put the areas in a new order', description: 'Every area id once.' })
  @Put('order')
  @ApiResponse({ status: 200, description: 'The areas in the new order', standardSchema: AdminArea.array() })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'AREA_ORDER_INCOMPLETE' })
  reorder(@CurrentUser() admin: AuthUser, @Body({ schema: AdminAreaOrderRequest }) body: AdminAreaOrderRequest): Promise<AdminArea[]> {
    return this.areas.reorder(admin.userId, body);
  }

  @ApiOperation({ summary: 'Rename an area', description: 'The whole name with the version seen.' })
  @Put(':id')
  @ApiResponse({ status: 200, description: 'Renamed', standardSchema: AdminArea })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'AREA_NAME_INVALID' })
  rename(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminRenameAreaRequest }) body: AdminRenameAreaRequest): Promise<AdminArea> {
    return this.areas.rename(admin.userId, id, body);
  }

  @ApiOperation({
    summary: 'Hide an area',
    description: 'No longer offered to providers picking service areas or as a customer city filter; businesses already serving it carry on, and its bookings continue.',
  })
  @Post(':id/hide')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Hidden', standardSchema: AdminArea })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'AREA_ALREADY_HIDDEN' })
  hide(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminAreaVersionRequest }) body: AdminAreaVersionRequest): Promise<AdminArea> {
    return this.areas.hide(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Show a hidden area again' })
  @Post(':id/show')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Shown', standardSchema: AdminArea })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'AREA_NOT_HIDDEN' })
  show(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminAreaVersionRequest }) body: AdminAreaVersionRequest): Promise<AdminArea> {
    return this.areas.show(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Set a coming-soon area live', description: 'Only once its city boundary is loaded (by migration).' })
  @Post(':id/go-live')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Live', standardSchema: AdminArea })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: CONFLICT })
  @ApiResponse({ status: 422, description: 'AREA_ALREADY_LIVE, AREA_BOUNDARY_MISSING' })
  goLive(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminAreaVersionRequest }) body: AdminAreaVersionRequest): Promise<AdminArea> {
    return this.areas.goLive(admin.userId, id, body);
  }
}
