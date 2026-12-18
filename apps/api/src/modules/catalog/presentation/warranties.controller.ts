import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { EditWarrantyRequest, Id, ProviderWarranty, WarrantyRequest } from '@sernus/contracts';
import { z } from 'zod';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { WarrantiesUseCase } from '../application/warranties.js';

const LOCKED = 'BUSINESS_LOCKED: in review or not approved';

/**
 * Settings → Warranty (11.2): every member reads the business's warranties, the Owner and Admins
 * change them. Sent invoices keep their own copy, so changes here never reach them.
 */
@ApiTags('provider')
@ApiBearerAuth()
@MemberRoute()
@Controller('provider/warranties')
export class WarrantiesController {
  constructor(private readonly warranties: WarrantiesUseCase) {}

  @ApiOperation({ summary: 'List the business\'s warranties' })
  @Get()
  @ApiResponse({ status: 200, description: 'Warranties, oldest first, with the services they cover (deleted ones drop off)', standardSchema: z.array(ProviderWarranty) })
  list(@CurrentMember() member: Member): Promise<ProviderWarranty[]> {
    return this.warranties.list(member);
  }

  @ApiOperation({ summary: 'Add a warranty', description: 'The Owner or an Admin; at most 20, each covering some of the business\'s own services.' })
  @Post()
  @Idempotent()
  @ApiResponse({ status: 201, description: 'Added', standardSchema: ProviderWarranty })
  @ApiResponse({ status: 422, description: `WARRANTY_SERVICE_UNKNOWN (details.serviceIds), TOO_MANY_WARRANTIES, ${LOCKED}` })
  add(@CurrentMember() member: Member, @Body({ schema: WarrantyRequest }) body: WarrantyRequest): Promise<ProviderWarranty> {
    return this.warranties.create(member, body);
  }

  @ApiOperation({ summary: 'Edit a warranty', description: 'Sent invoices keep the copy they were sent with.' })
  @Put(':id')
  @ApiResponse({ status: 200, description: 'Saved (the same details change nothing)', standardSchema: ProviderWarranty })
  @ApiResponse({ status: 409, description: 'CONFLICT: changed since the screen loaded' })
  @ApiResponse({ status: 422, description: `WARRANTY_SERVICE_UNKNOWN (details.serviceIds), ${LOCKED}` })
  edit(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: EditWarrantyRequest }) body: EditWarrantyRequest): Promise<ProviderWarranty> {
    return this.warranties.edit(member, id, body);
  }

  @ApiOperation({ summary: 'Delete a warranty', description: 'Sent invoices keep the copy they were sent with.' })
  @Delete(':id')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Deleted' })
  @ApiResponse({ status: 422, description: LOCKED })
  async remove(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<void> {
    await this.warranties.remove(member, id);
  }
}
