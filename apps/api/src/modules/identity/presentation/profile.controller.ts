import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ChangeEmailRequest,
  ChangePasswordRequest,
  ChangePhoneRequest,
  ConfirmPhoneChangeRequest,
  CreateAddressRequest,
  DeleteAccountRequest,
  Id,
  PhoneChanged,
  Profile,
  RegisterPushTokenRequest,
  SavedAddress,
  UpdateAddressRequest,
  UpdateProfileRequest,
  VerificationSent,
} from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { ChangeEmailUseCase } from '../application/change-email.use-case.js';
import { ChangePasswordUseCase } from '../application/change-password.use-case.js';
import { ConfirmPhoneChangeUseCase, RequestPhoneChangeUseCase } from '../application/change-phone.use-case.js';
import { DeleteAccountUseCase } from '../application/delete-account.use-case.js';
import { GetProfileUseCase, UpdateProfileUseCase } from '../application/profile.use-case.js';
import { PushTokensUseCase } from '../application/push-tokens.use-case.js';
import { SavedAddressesUseCase } from '../application/saved-addresses.use-case.js';

const MINUTE = 60_000;
/** Routes that check the current password: like log in (wrong ones also count toward its lockout). */
const PASSWORD_ROUTE = { default: { limit: 10, ttl: MINUTE } };
const WRONG_PASSWORD = 'WRONG_PASSWORD (details.attemptsLeft) or LOG_IN_LOCKED (details.retryAt)';

/**
 * The logged-in account (Profile, C08 and P10): account details, language, email, phone and password
 * changes, delete account, this device's push token, and a customer's saved addresses.
 */
@ApiTags('user')
@ApiBearerAuth()
@Controller('user')
export class ProfileController {
  constructor(
    private readonly getProfile: GetProfileUseCase,
    private readonly updateProfile: UpdateProfileUseCase,
    private readonly changeEmailTo: ChangeEmailUseCase,
    private readonly changePasswordTo: ChangePasswordUseCase,
    private readonly requestPhoneChange: RequestPhoneChangeUseCase,
    private readonly confirmPhoneChange: ConfirmPhoneChangeUseCase,
    private readonly deleteAccountOf: DeleteAccountUseCase,
    private readonly pushTokens: PushTokensUseCase,
    private readonly addresses: SavedAddressesUseCase,
  ) {}

  @ApiOperation({ summary: 'Get my account' })
  @Get()
  @ApiResponse({ status: 200, description: 'Account details', standardSchema: Profile })
  profile(@CurrentUser() user: AuthUser): Promise<Profile> {
    return this.getProfile.execute(user.userId);
  }

  @ApiOperation({ summary: 'Change my name or language' })
  @Patch()
  @ApiResponse({ status: 200, description: 'Name or language saved', standardSchema: Profile })
  update(@CurrentUser() user: AuthUser, @Body({ schema: UpdateProfileRequest }) body: UpdateProfileRequest): Promise<Profile> {
    return this.updateProfile.execute(user.userId, body);
  }

  @ApiOperation({ summary: 'Change my email', description: 'Asks for the password. A confirmation link goes to the new email; the old one stays in use until it is confirmed.' })
  @Post('email')
  @HttpCode(202)
  @Throttle(PASSWORD_ROUTE)
  @ApiResponse({ status: 202, description: 'A confirmation link is on its way to the new email; a confirmed email stays in use until then' })
  @ApiResponse({ status: 422, description: WRONG_PASSWORD })
  async changeEmail(@CurrentUser() user: AuthUser, @Body({ schema: ChangeEmailRequest }) body: ChangeEmailRequest): Promise<void> {
    await this.changeEmailTo.execute(user.userId, body);
  }

  @ApiOperation({ summary: 'Change my password', description: 'Asks for the current password. Every other device is logged out.' })
  @Post('password')
  @HttpCode(204)
  @Throttle(PASSWORD_ROUTE)
  @ApiResponse({ status: 204, description: 'Password changed; every other device is logged out' })
  @ApiResponse({ status: 422, description: WRONG_PASSWORD })
  async changePassword(@CurrentUser() user: AuthUser, @Body({ schema: ChangePasswordRequest }) body: ChangePasswordRequest): Promise<void> {
    await this.changePasswordTo.execute(user, body);
  }

  @ApiOperation({ summary: 'Change my phone: send a code to the new number', description: 'Asks for the password. Finish with `POST /user/phone/verify`.' })
  @Post('phone')
  @HttpCode(200)
  // Sends a paid code, like sign-up.
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'Code sent to the new number', standardSchema: VerificationSent })
  @ApiResponse({ status: 403, description: 'CUSTOMER_BANNED: a suspended account keeps its phone' })
  @ApiResponse({ status: 422, description: `PHONE_UNCHANGED, PHONE_TAKEN, ${WRONG_PASSWORD}, VERIFICATION_RESEND_TOO_SOON, VERIFICATION_SEND_LIMIT` })
  changePhone(@CurrentUser() user: AuthUser, @Body({ schema: ChangePhoneRequest }) body: ChangePhoneRequest): Promise<VerificationSent> {
    return this.requestPhoneChange.execute(user.userId, body);
  }

  @ApiOperation({ summary: 'Confirm the new phone with its code', description: 'Every other device is logged out.' })
  @Post('phone/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'Phone changed; every other device is logged out', standardSchema: PhoneChanged })
  @ApiResponse({ status: 403, description: 'CUSTOMER_BANNED: a suspended account keeps its phone' })
  @ApiResponse({ status: 422, description: 'VERIFICATION_CODE_INVALID, VERIFICATION_CODE_EXPIRED, VERIFICATION_LOCKED, PHONE_CHANGE_EXPIRED, PHONE_TAKEN' })
  verifyPhone(@CurrentUser() user: AuthUser, @Body({ schema: ConfirmPhoneChangeRequest }) body: ConfirmPhoneChangeRequest): Promise<PhoneChanged> {
    return this.confirmPhoneChange.execute(user, body);
  }

  @ApiOperation({ summary: 'Delete my account', description: 'Asks for the password. Refused with `ACCOUNT_DELETION_BLOCKED` while something is still going or Sernus bans the customer (see `details.reason`).' })
  @Post('delete')
  @HttpCode(204)
  @Throttle(PASSWORD_ROUTE)
  @ApiResponse({ status: 204, description: 'Account deleted; every device is logged out' })
  @ApiResponse({ status: 422, description: `ACCOUNT_DELETION_BLOCKED (details.reason) or ${WRONG_PASSWORD}` })
  async deleteAccount(@CurrentUser() user: AuthUser, @Body({ schema: DeleteAccountRequest }) body: DeleteAccountRequest): Promise<void> {
    await this.deleteAccountOf.execute(user, body);
  }

  @ApiOperation({ summary: 'Register this device for push notifications' })
  @Put('push-token')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: "This device's push token is saved; log out removes it" })
  async registerPushToken(@CurrentUser() user: AuthUser, @Body({ schema: RegisterPushTokenRequest }) body: RegisterPushTokenRequest): Promise<void> {
    await this.pushTokens.register(user, body);
  }

  @ApiOperation({ summary: 'Stop push notifications on this device' })
  @Delete('push-token')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'No more pushes to this device' })
  async removePushToken(@CurrentUser() user: AuthUser): Promise<void> {
    await this.pushTokens.remove(user);
  }

  @ApiOperation({ summary: 'List my saved addresses (customers)' })
  @Get('addresses')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'Saved addresses, default first', standardSchema: SavedAddress.array() })
  listAddresses(@CurrentUser() user: AuthUser): Promise<SavedAddress[]> {
    return this.addresses.list(user.userId);
  }

  @ApiOperation({ summary: 'Save an address (customers)' })
  @Post('addresses')
  @AccountKind('customer')
  @Idempotent()
  @ApiResponse({ status: 201, description: 'Address saved; the first one is the default', standardSchema: SavedAddress })
  @ApiResponse({ status: 422, description: 'ADDRESS_LIMIT (details.max)' })
  addAddress(@CurrentUser() user: AuthUser, @Body({ schema: CreateAddressRequest }) body: CreateAddressRequest): Promise<SavedAddress> {
    return this.addresses.add(user.userId, body);
  }

  @ApiOperation({ summary: 'Edit a saved address (customers)' })
  @Patch('addresses/:id')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'Address saved', standardSchema: SavedAddress })
  @ApiResponse({ status: 422, description: 'DEFAULT_ADDRESS_REQUIRED' })
  updateAddress(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: UpdateAddressRequest }) body: UpdateAddressRequest,
  ): Promise<SavedAddress> {
    return this.addresses.update(user.userId, id, body);
  }

  @ApiOperation({ summary: 'Delete a saved address (customers)' })
  @Delete('addresses/:id')
  @AccountKind('customer')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Address removed; if it was the default, the newest other one is now' })
  async removeAddress(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<void> {
    await this.addresses.remove(user.userId, id);
  }
}
