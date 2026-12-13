import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Id, ListingRequest, ProviderListing } from '@sernus/contracts';
import { z } from 'zod';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import {
  CreateListingUseCase,
  DeleteListingUseCase,
  ListListingsUseCase,
  PauseListingUseCase,
  ResumeListingUseCase,
  UpdateListingUseCase,
} from '../application/listings.use-case.js';

const LOCKED = 'BUSINESS_LOCKED: in review or not approved';

/**
 * The provider's own services (setup step 3, later Settings → Services): every member reads them,
 * admins and the Owner change them. Each change goes out as ListingChanged.
 */
@ApiTags('provider')
@ApiBearerAuth()
@MemberRoute()
@Controller('provider/services')
export class ServicesController {
  constructor(
    private readonly list: ListListingsUseCase,
    private readonly create: CreateListingUseCase,
    private readonly update: UpdateListingUseCase,
    private readonly pause: PauseListingUseCase,
    private readonly resume: ResumeListingUseCase,
    private readonly remove: DeleteListingUseCase,
  ) {}

  @ApiOperation({ summary: 'List the business\'s services' })
  @Get()
  @ApiResponse({ status: 200, description: 'Services, oldest first (paused ones included)', standardSchema: z.array(ProviderListing) })
  services(@CurrentMember() member: Member): Promise<ProviderListing[]> {
    return this.list.execute(member);
  }

  @ApiOperation({ summary: 'Add a service (standard or by quote)' })
  @Post()
  @Idempotent()
  @ApiResponse({ status: 201, description: 'Added, active', standardSchema: ProviderListing })
  @ApiResponse({ status: 422, description: `LISTING_NEEDS_CATEGORY, SERVICE_TYPE_NOT_ALLOWED, TOO_MANY_LISTINGS, ${LOCKED}` })
  add(@CurrentMember() member: Member, @Body({ schema: ListingRequest }) body: ListingRequest): Promise<ProviderListing> {
    return this.create.execute(member, body);
  }

  @ApiOperation({ summary: 'Edit a service', description: 'A new price applies to new bookings only.' })
  @Put(':id')
  @ApiResponse({ status: 200, description: 'Saved; a new price applies to new bookings only', standardSchema: ProviderListing })
  @ApiResponse({ status: 422, description: `SERVICE_TYPE_LOCKED, SERVICE_TYPE_NOT_ALLOWED, ${LOCKED}` })
  edit(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: ListingRequest }) body: ListingRequest): Promise<ProviderListing> {
    return this.update.execute(member, id, body);
  }

  @ApiOperation({ summary: 'Pause a service', description: 'Hidden from the profile and search; confirmed bookings go ahead. Refused while bookings for it wait for an answer.' })
  @Post(':id/pause')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Hidden from profile and search; its bookings go ahead', standardSchema: ProviderListing })
  @ApiResponse({ status: 422, description: 'SERVICE_HAS_PENDING (details.bookingIds: confirm or decline them first)' })
  paused(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<ProviderListing> {
    return this.pause.execute(member, id);
  }

  @ApiOperation({ summary: 'Resume a paused service' })
  @Post(':id/resume')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Bookable again', standardSchema: ProviderListing })
  resumed(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<ProviderListing> {
    return this.resume.execute(member, id);
  }

  @ApiOperation({ summary: 'Delete a service', description: 'Past bookings keep its name.' })
  @Delete(':id')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Deleted (past bookings keep its name)' })
  @ApiResponse({ status: 422, description: `LAST_LISTING: add another service first, ${LOCKED}` })
  async deleted(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<void> {
    await this.remove.execute(member, id);
  }
}
