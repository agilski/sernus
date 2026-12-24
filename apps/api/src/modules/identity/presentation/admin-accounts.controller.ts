import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AdminAccountQuery,
  AdminAccountSummary,
  AdminAccountView,
  AdminBanRequest,
  AdminChangeEmailRequest,
  AdminResendLinkRequest,
  AdminRevealRequest,
  AdminRevealedContact,
  AdminSupportRequest,
  AdminWarnRequest,
  Id,
} from '@sernus/contracts';
import { AdminRoute, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { AccountSupportUseCase } from '../application/account-support.js';

const NOT_FOUND = 'No active customer or staff account with this id';
const CHECK = 'SUPPORT_CHECK_NOT_ENOUGH (Owner confirmed only for an Admin or Operator in a team; a staff email change needs the Owner or an ID document)';

/** S01 Accounts: find an account and help its holder. Contacts masked (a reveal is logged); every action in the admin log. */
@ApiTags('admin')
@ApiBearerAuth()
@AdminRoute()
@Controller('admin/accounts')
export class AdminAccountsController {
  constructor(private readonly support: AccountSupportUseCase) {}

  @ApiOperation({ summary: 'Find accounts', description: 'A phone in any form, an exact email, or part of a name. Active customer and staff accounts, newest first, at most 50.' })
  @Get()
  @ApiResponse({ status: 200, description: 'Matches, contacts masked', standardSchema: AdminAccountSummary.array() })
  search(@Query({ schema: AdminAccountQuery }) query: AdminAccountQuery): Promise<AdminAccountSummary[]> {
    return this.support.search(query);
  }

  @ApiOperation({ summary: 'An account: email state, log-in pause, team, deletion blocker' })
  @Get(':id')
  @ApiResponse({ status: 200, description: 'The account', standardSchema: AdminAccountView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  get(@Param('id', { schema: Id }) id: string): Promise<AdminAccountView> {
    return this.support.get(id);
  }

  @ApiOperation({
    summary: 'Show one contact in full',
    description: 'One field (phone, or email with the one waiting to be confirmed) and a reason code. Logged in the admin log with the field and reason; the holder is not told.',
  })
  @Post(':id/reveal')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'The field in full', standardSchema: AdminRevealedContact })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  reveal(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminRevealRequest }) body: AdminRevealRequest): Promise<AdminRevealedContact> {
    return this.support.reveal(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Unlock log in after too many wrong passwords' })
  @Post(':id/unlock')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Unlocked', standardSchema: AdminAccountView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 422, description: `NOT_LOCKED, ${CHECK}` })
  unlock(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminSupportRequest }) body: AdminSupportRequest): Promise<AdminAccountView> {
    return this.support.unlock(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Change the email', description: 'Applies at once, unconfirmed; a confirmation link goes to it and a notice to the old confirmed email.' })
  @Post(':id/email')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Changed', standardSchema: AdminAccountView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: 'The account changed meanwhile (or was deleted); reload' })
  @ApiResponse({ status: 422, description: `EMAIL_UNCHANGED, EMAIL_TAKEN, EMAIL_RESEND_TOO_SOON, EMAIL_SEND_LIMIT, ${CHECK}` })
  changeEmail(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminChangeEmailRequest }) body: AdminChangeEmailRequest): Promise<AdminAccountView> {
    return this.support.changeEmail(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Send a confirmation or password reset link again', description: 'A reset link only to a confirmed email. Same send limits as the apps.' })
  @Post(':id/resend-link')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Asked; the worker sends it', standardSchema: AdminAccountView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 422, description: `EMAIL_ALREADY_CONFIRMED, EMAIL_NOT_CONFIRMED, EMAIL_RESEND_TOO_SOON, EMAIL_SEND_LIMIT, ${CHECK}` })
  resendLink(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminResendLinkRequest }) body: AdminResendLinkRequest): Promise<AdminAccountView> {
    return this.support.resendLink(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Warn a customer', description: 'A reason code and an optional note (shown only in the app). The customer gets a line and a push.' })
  @Post(':id/warn')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Warned', standardSchema: AdminAccountView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 422, description: 'NOT_A_CUSTOMER' })
  warn(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminWarnRequest }) body: AdminWarnRequest): Promise<AdminAccountView> {
    return this.support.warn(admin.userId, id, body);
  }

  @ApiOperation({
    summary: 'Ban a customer',
    description: 'They can still log in, read only: no new bookings, quotes or chat. Booked work goes ahead; Pending bookings and open quote requests are cancelled.',
  })
  @Post(':id/ban')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Banned', standardSchema: AdminAccountView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: 'The ban changed meanwhile (or the account was deleted); reload' })
  @ApiResponse({ status: 422, description: 'NOT_A_CUSTOMER, ALREADY_BANNED' })
  ban(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminBanRequest }) body: AdminBanRequest): Promise<AdminAccountView> {
    return this.support.ban(admin.userId, id, body);
  }

  @ApiOperation({ summary: 'Lift a customer’s ban' })
  @Post(':id/unban')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Ban lifted', standardSchema: AdminAccountView })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 409, description: 'The ban changed meanwhile (or the account was deleted); reload' })
  @ApiResponse({ status: 422, description: 'NOT_BANNED' })
  unban(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string): Promise<AdminAccountView> {
    return this.support.unban(admin.userId, id);
  }

  @ApiOperation({ summary: 'Delete the account', description: 'Same blockers as deleting it yourself (a service going, still in a team); no password.' })
  @Post(':id/delete')
  @HttpCode(204)
  @Idempotent()
  @ApiResponse({ status: 204, description: 'Deleted' })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 422, description: `ACCOUNT_DELETION_BLOCKED (details.reason), ${CHECK}` })
  async delete(@CurrentUser() admin: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: AdminSupportRequest }) body: AdminSupportRequest): Promise<void> {
    await this.support.delete(admin.userId, id, body);
  }
}
