import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AddBankAccountRequest,
  AddClosedDateRequest,
  BusinessBasicsRequest,
  Id,
  LocalDate,
  LocationRequest,
  OnlineLinksRequest,
  OwnerIdView,
  PhotosRequest,
  ProviderPaymentMethod,
  ProviderProfile,
  RejectedPaymentMethod,
  SetOwnerIdRequest,
  SetQrisRequest,
  WorkingHoursRequest,
} from '@sernus/contracts';
import { z } from 'zod';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { GetOwnerIdUseCase, SetOwnerIdUseCase } from '../application/owner-id.use-case.js';
import { RecentPaymentRejectionsUseCase } from '../application/payment-review.js';
import {
  AddBankAccountUseCase,
  ListPaymentMethodsUseCase,
  MakeMainAccountUseCase,
  RemovePaymentMethodUseCase,
  SetQrisUseCase,
} from '../application/payment-methods.use-case.js';
import {
  AddClosedDateUseCase,
  GetProfileUseCase,
  RemoveClosedDateUseCase,
  SetLinksUseCase,
  SetLocationUseCase,
  SetPhotosUseCase,
  SetWorkingHoursUseCase,
  UpdateBasicsUseCase,
} from '../application/setup.use-case.js';

const LOCKED = 'BUSINESS_LOCKED: in review or not approved';
const PaymentMethods = z.array(ProviderPaymentMethod);

/**
 * The setup steps (P07) and the same edits in Settings later. Every member reads the profile;
 * admins and the Owner edit it; only the Owner edits payment methods and the KTP. Each save
 * checks the business's version: 409 when another member saved first.
 */
@ApiTags('provider')
@ApiBearerAuth()
@MemberRoute()
@Controller('provider/profile')
export class BusinessProfileController {
  constructor(
    private readonly getProfile: GetProfileUseCase,
    private readonly updateBasics: UpdateBasicsUseCase,
    private readonly setLocation: SetLocationUseCase,
    private readonly setPhotos: SetPhotosUseCase,
    private readonly setHours: SetWorkingHoursUseCase,
    private readonly setLinks: SetLinksUseCase,
    private readonly addClosedDate: AddClosedDateUseCase,
    private readonly removeClosedDate: RemoveClosedDateUseCase,
  ) {}

  @ApiOperation({ summary: 'Get the business profile' })
  @Get()
  @ApiResponse({ status: 200, description: 'Everything the setup steps edit', standardSchema: ProviderProfile })
  profile(@CurrentMember() member: Member): Promise<ProviderProfile> {
    return this.getProfile.execute(member);
  }

  @ApiOperation({ summary: 'Save business basics (setup step 1)', description: 'Name, details, experience and category. The category locks once Sernus approves.' })
  @Put('basics')
  @ApiResponse({ status: 200, description: 'Step 1 saved', standardSchema: ProviderProfile })
  @ApiResponse({ status: 422, description: `CATEGORY_UNKNOWN, CATEGORY_LOCKED, CATEGORY_SUGGESTION_REQUIRED, ${LOCKED}` })
  basics(@CurrentMember() member: Member, @Body({ schema: BusinessBasicsRequest }) body: BusinessBasicsRequest): Promise<ProviderProfile> {
    return this.updateBasics.execute(member, body);
  }

  @ApiOperation({ summary: 'Save the location and cities served (setup step 2)' })
  @Put('location')
  @ApiResponse({ status: 200, description: 'Step 2 saved', standardSchema: ProviderProfile })
  @ApiResponse({ status: 422, description: `AREA_NOT_AVAILABLE (details.areaIds), ${LOCKED}` })
  location(@CurrentMember() member: Member, @Body({ schema: LocationRequest }) body: LocationRequest): Promise<ProviderProfile> {
    return this.setLocation.execute(member, body);
  }

  @ApiOperation({ summary: 'Save the photos (setup step 6)', description: 'Cover, profile photo and gallery (up to 24), as uploaded media ids. Photos left out are deleted.' })
  @Put('photos')
  @ApiResponse({ status: 200, description: 'Step 6 saved; photos left out are deleted', standardSchema: ProviderProfile })
  @ApiResponse({ status: 422, description: `MEDIA_WRONG_PURPOSE, MEDIA_NOT_UPLOADED, MEDIA_IN_USE, ${LOCKED}` })
  photos(@CurrentMember() member: Member, @Body({ schema: PhotosRequest }) body: PhotosRequest): Promise<ProviderProfile> {
    return this.setPhotos.execute(member, body);
  }

  @ApiOperation({ summary: 'Save working hours (setup step 7)' })
  @Put('working-hours')
  @ApiResponse({ status: 200, description: 'Step 7 saved', standardSchema: ProviderProfile })
  hours(@CurrentMember() member: Member, @Body({ schema: WorkingHoursRequest }) body: WorkingHoursRequest): Promise<ProviderProfile> {
    return this.setHours.execute(member, body);
  }

  @ApiOperation({ summary: 'Save online links (setup step 8)' })
  @Put('links')
  @ApiResponse({ status: 200, description: 'Step 8 saved', standardSchema: ProviderProfile })
  links(@CurrentMember() member: Member, @Body({ schema: OnlineLinksRequest }) body: OnlineLinksRequest): Promise<ProviderProfile> {
    return this.setLinks.execute(member, body);
  }

  @ApiOperation({ summary: 'Close the business on a day' })
  @Post('closed-dates')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Closed that day (a second call changes the reason)' })
  @ApiResponse({ status: 422, description: `CLOSED_DATE_IN_PAST, CLOSED_DATE_TOO_FAR (over a year ahead), ${LOCKED}` })
  async closed(@CurrentMember() member: Member, @Body({ schema: AddClosedDateRequest }) body: AddClosedDateRequest): Promise<void> {
    await this.addClosedDate.execute(member, body);
  }

  @ApiOperation({ summary: 'Open a closed day again' })
  @Delete('closed-dates/:date')
  @HttpCode(204)
  async reopen(@CurrentMember() member: Member, @Param('date', { schema: LocalDate }) date: string): Promise<void> {
    await this.removeClosedDate.execute(member, date);
  }
}

@ApiTags('provider')
@ApiBearerAuth()
@MemberRoute()
@Controller('provider/payment-methods')
export class PaymentMethodsController {
  constructor(
    private readonly list: ListPaymentMethodsUseCase,
    private readonly addBank: AddBankAccountUseCase,
    private readonly setQris: SetQrisUseCase,
    private readonly makeMain: MakeMainAccountUseCase,
    private readonly removeMethod: RemovePaymentMethodUseCase,
    private readonly rejections: RecentPaymentRejectionsUseCase,
  ) {}

  @ApiOperation({ summary: 'List bank accounts and QRIS', description: 'Once live, a new one is `pending` until Sernus approves it; customers never see a pending one.' })
  @Get()
  @ApiResponse({ status: 200, description: 'Bank accounts (one main) and QRIS', standardSchema: PaymentMethods })
  methods(@CurrentMember() member: Member): Promise<ProviderPaymentMethod[]> {
    return this.list.execute(member);
  }

  @ApiOperation({
    summary: 'Recently rejected payment methods',
    description: 'What Sernus turned down in the last 30 days (the method itself was removed): reason and note, newest first.',
  })
  @Get('rejected')
  @ApiResponse({ status: 200, description: 'Rejections of the last 30 days, newest first', standardSchema: RejectedPaymentMethod.array() })
  rejected(@CurrentMember() member: Member): Promise<RejectedPaymentMethod[]> {
    return this.rejections.execute(member);
  }

  @ApiOperation({
    summary: 'Add a bank account (Owner)',
    description: 'Up to 5. The first one becomes the main account customers pay into. Once live it waits for Sernus (`pending`) and the old main stays main until approved.',
  })
  @Post('bank-accounts')
  @Idempotent()
  @ApiResponse({ status: 201, description: 'Added; the first one is the main account', standardSchema: PaymentMethods })
  @ApiResponse({ status: 422, description: `BANK_ACCOUNT_EXISTS, TOO_MANY_BANK_ACCOUNTS, ${LOCKED}` })
  bank(@CurrentMember() member: Member, @Body({ schema: AddBankAccountRequest }) body: AddBankAccountRequest): Promise<ProviderPaymentMethod[]> {
    return this.addBank.execute(member, body);
  }

  @ApiOperation({
    summary: 'Set the QRIS image (Owner)',
    description: 'An uploaded media id; a new one replaces the old. Once live the old one goes at once and the new one waits for Sernus (`pending`).',
  })
  @Put('qris')
  @ApiResponse({ status: 200, description: 'The QRIS image (a new one replaces the old)', standardSchema: PaymentMethods })
  @ApiResponse({ status: 422, description: `LAST_PAYMENT_METHOD (live, the old QRIS is the only approved method), ${LOCKED}` })
  qris(@CurrentMember() member: Member, @Body({ schema: SetQrisRequest }) body: SetQrisRequest): Promise<ProviderPaymentMethod[]> {
    return this.setQris.execute(member, body);
  }

  @ApiOperation({ summary: 'Make a bank account the main one (Owner)' })
  @Post(':id/main')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Now the account customers pay into', standardSchema: PaymentMethods })
  @ApiResponse({ status: 422, description: `PAYMENT_METHOD_PENDING (Sernus checks it first), ${LOCKED}` })
  main(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<ProviderPaymentMethod[]> {
    return this.makeMain.execute(member, id);
  }

  @ApiOperation({ summary: 'Remove a bank account or the QRIS (Owner)', description: 'The last payment method can\'t be removed once the business is live.' })
  @Delete(':id')
  @ApiResponse({ status: 200, description: 'Removed', standardSchema: PaymentMethods })
  @ApiResponse({ status: 422, description: `MAIN_ACCOUNT_REMOVAL, LAST_PAYMENT_METHOD (live: the last approved one), ${LOCKED}` })
  remove(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<ProviderPaymentMethod[]> {
    return this.removeMethod.execute(member, id);
  }
}

@ApiTags('provider')
@ApiBearerAuth()
@MemberRoute()
@Controller('provider/owner-id')
export class OwnerIdController {
  constructor(
    private readonly getOwnerId: GetOwnerIdUseCase,
    private readonly setOwnerId: SetOwnerIdUseCase,
  ) {}

  @ApiOperation({ summary: 'Whether the Owner\'s KTP is uploaded', description: 'Only whether it exists: the photo itself opens for Sernus admin only.' })
  @Get()
  @ApiResponse({ status: 200, description: 'Whether the KTP is uploaded (the photo opens for Sernus only)', standardSchema: OwnerIdView })
  status(@CurrentMember() member: Member): Promise<OwnerIdView> {
    return this.getOwnerId.execute(member);
  }

  @ApiOperation({ summary: 'Upload the Owner\'s KTP (setup step 5, Owner)', description: 'An uploaded media id; a replaced KTP is deleted. Sernus deletes it 30 days after approval.' })
  @Put()
  @ApiResponse({ status: 200, description: 'Step 5 saved; a replaced KTP is deleted', standardSchema: OwnerIdView })
  @ApiResponse({ status: 422, description: `OWNER_ID_LOCKED (after approval), ${LOCKED}` })
  upload(@CurrentMember() member: Member, @Body({ schema: SetOwnerIdRequest }) body: SetOwnerIdRequest): Promise<OwnerIdView> {
    return this.setOwnerId.execute(member, body);
  }
}
