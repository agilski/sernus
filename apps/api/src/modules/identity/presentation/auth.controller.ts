import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AuthSession,
  ConfirmEmailRequest,
  CurrentSession,
  EmailConfirmed,
  ForgotPasswordRequest,
  ResetLinkPreview,
  ResetLinkPreviewRequest,
  ResetPasswordRequest,
  LogInRequest,
  RefreshTokenRequest,
  ResendVerificationCodeRequest,
  SignUpRequest,
  SignUpResponse,
  VerificationSent,
  VerifyPhoneRequest,
  VerifyPhoneResponse,
} from '@sernus/contracts';
import { AccountKind, CurrentUser, Public, type AuthUser } from '../../../shared/presentation/auth.js';
import { ConfirmEmailUseCase } from '../application/confirm-email.use-case.js';
import { ForgotPasswordUseCase } from '../application/forgot-password.use-case.js';
import { GetCurrentSessionUseCase } from '../application/get-current-session.use-case.js';
import { RequestEmailConfirmationUseCase } from '../application/request-email-confirmation.use-case.js';
import { PreviewResetLinkUseCase, ResetPasswordUseCase } from '../application/reset-password.use-case.js';
import { LogInUseCase } from '../application/log-in.use-case.js';
import { LogOutAllUseCase, LogOutUseCase } from '../application/log-out.use-case.js';
import { RefreshSessionUseCase } from '../application/refresh-session.use-case.js';
import { ResendVerificationCodeUseCase } from '../application/resend-verification-code.use-case.js';
import { SignUpUseCase } from '../application/sign-up.use-case.js';
import { VerifyPhoneUseCase } from '../application/verify-phone.use-case.js';

const MINUTE = 60_000;

/**
 * Customer sign-up and phone verification, log in, refresh and log out, email confirmation and
 * forgot password (C08). Public except `GET /auth/session` and resending the confirmation link. Codes cost money
 * and passwords can be guessed, so these routes tighten the global rate limit with `@Throttle`
 * (counted per client IP on public routes) on top of the per-account limits in the domain.
 */
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly signUpUser: SignUpUseCase,
    private readonly verifyPhone: VerifyPhoneUseCase,
    private readonly resendCode: ResendVerificationCodeUseCase,
    private readonly logInUser: LogInUseCase,
    private readonly refreshSession: RefreshSessionUseCase,
    private readonly logOutDevice: LogOutUseCase,
    private readonly logOutEverywhere: LogOutAllUseCase,
    private readonly currentSession: GetCurrentSessionUseCase,
    private readonly requestEmailConfirmation: RequestEmailConfirmationUseCase,
    private readonly confirmEmailLink: ConfirmEmailUseCase,
    private readonly forgotPasswordFor: ForgotPasswordUseCase,
    private readonly resetPasswordWith: ResetPasswordUseCase,
    private readonly previewResetLink: PreviewResetLinkUseCase,
  ) {}

  @Public()
  @ApiOperation({ summary: 'Sign up as a customer', description: 'Creates the account and sends a code to the phone (WhatsApp, SMS fallback). Verify it with `POST /auth/phone-verification/verify`, which logs the device in.' })
  @Post('customer/sign-up')
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiResponse({ status: 201, description: 'Account created, code sent', standardSchema: SignUpResponse })
  signUp(@Body({ schema: SignUpRequest }) body: SignUpRequest): Promise<SignUpResponse> {
    return this.signUpUser.execute('customer', body);
  }

  /** A business Owner (provider app). After verifying the phone, the app starts the business: POST /provider/business. */
  @Public()
  @ApiOperation({ summary: 'Sign up as provider staff', description: 'Same flow as customers, for the provider app. After verifying the phone, a business Owner starts the business (`POST /provider/business`); an invited member joins instead (`POST /invites/join`).' })
  @Post('staff/sign-up')
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiResponse({ status: 201, description: 'Staff account created, code sent', standardSchema: SignUpResponse })
  signUpStaff(@Body({ schema: SignUpRequest }) body: SignUpRequest): Promise<SignUpResponse> {
    return this.signUpUser.execute('staff', body);
  }

  @Public()
  @ApiOperation({ summary: 'Verify the phone with its code and log in' })
  @Post('phone-verification/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'Phone verified, account active', standardSchema: VerifyPhoneResponse })
  verify(@Body({ schema: VerifyPhoneRequest }) body: VerifyPhoneRequest): Promise<VerifyPhoneResponse> {
    return this.verifyPhone.execute(body);
  }

  @Public()
  @ApiOperation({ summary: 'Send the verification code again' })
  @Post('phone-verification/resend')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'New code sent', standardSchema: VerificationSent })
  resend(@Body({ schema: ResendVerificationCodeRequest }) body: ResendVerificationCodeRequest): Promise<VerificationSent> {
    return this.resendCode.execute(body);
  }

  @Public()
  @ApiOperation({ summary: 'Log in as a customer' })
  @Post('customer/log-in')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'Logged in', standardSchema: AuthSession })
  @ApiResponse({ status: 401, description: 'INVALID_CREDENTIALS' })
  @ApiResponse({ status: 422, description: 'LOG_IN_LOCKED (details.retryAt)' })
  logIn(@Body({ schema: LogInRequest }) body: LogInRequest): Promise<AuthSession> {
    return this.logInUser.execute('customer', body);
  }

  @Public()
  @ApiOperation({ summary: 'Log in as provider staff' })
  @Post('staff/log-in')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'Logged in to the provider app', standardSchema: AuthSession })
  @ApiResponse({ status: 401, description: 'INVALID_CREDENTIALS' })
  @ApiResponse({ status: 422, description: 'LOG_IN_LOCKED (details.retryAt)' })
  logInStaff(@Body({ schema: LogInRequest }) body: LogInRequest): Promise<AuthSession> {
    return this.logInUser.execute('staff', body);
  }

  @Public()
  @ApiOperation({ summary: 'Swap the refresh token for new tokens', description: 'Each refresh token works once and comes back replaced. A used one sent again ends the whole session, because someone copied it.' })
  @Post('refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'New access and refresh tokens; the one sent is used up', standardSchema: AuthSession })
  @ApiResponse({ status: 401, description: 'SESSION_ENDED: log in again' })
  @ApiResponse({ status: 409, description: 'Another refresh with this token just won: keep its tokens' })
  refresh(@Body({ schema: RefreshTokenRequest }) body: RefreshTokenRequest): Promise<AuthSession> {
    return this.refreshSession.execute(body);
  }

  @Public()
  @ApiOperation({ summary: 'Log out this device' })
  @Post('log-out')
  @HttpCode(204)
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @ApiResponse({ status: 204, description: 'This device is logged out' })
  logOut(@Body({ schema: RefreshTokenRequest }) body: RefreshTokenRequest): Promise<void> {
    return this.logOutDevice.execute(body);
  }

  @Public()
  @ApiOperation({ summary: 'Log out of every device' })
  @Post('log-out-all')
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 204, description: 'Every device of the account is logged out' })
  @ApiResponse({ status: 401, description: 'SESSION_ENDED: the token no longer works' })
  logOutAll(@Body({ schema: RefreshTokenRequest }) body: RefreshTokenRequest): Promise<void> {
    return this.logOutEverywhere.execute(body);
  }

  @ApiOperation({ summary: 'Who is signed in with this token' })
  @Get('session')
  // The admin web asks who is logged in too.
  @AccountKind('customer', 'staff', 'admin')
  @ApiBearerAuth()
  @ApiResponse({ status: 200, description: 'The access token works and its session is active', standardSchema: CurrentSession })
  @ApiResponse({ status: 401, description: 'UNAUTHENTICATED, ACCESS_TOKEN_EXPIRED (refresh, then retry) or SESSION_ENDED (log in again)' })
  session(@CurrentUser() user: AuthUser): Promise<CurrentSession> {
    return this.currentSession.execute(user);
  }

  @ApiOperation({ summary: 'Send the email confirmation link again' })
  @Post('email-confirmation/resend')
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiBearerAuth()
  @ApiResponse({ status: 202, description: 'A new confirmation link is on its way; earlier links stop working' })
  @ApiResponse({ status: 422, description: 'EMAIL_ALREADY_CONFIRMED, EMAIL_RESEND_TOO_SOON or EMAIL_SEND_LIMIT (details.retryAt)' })
  async resendEmailConfirmation(@CurrentUser() user: AuthUser): Promise<void> {
    await this.requestEmailConfirmation.execute(user.userId);
  }

  @Public()
  @ApiOperation({ summary: 'Confirm the email with the token from the link' })
  @Post('email-confirmation/confirm')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'Email confirmed', standardSchema: EmailConfirmed })
  @ApiResponse({ status: 401, description: 'EMAIL_LINK_EXPIRED: ask for a new link' })
  @ApiResponse({ status: 422, description: 'EMAIL_TAKEN: another account confirmed this email first' })
  confirmEmail(@Body({ schema: ConfirmEmailRequest }) body: ConfirmEmailRequest): Promise<EmailConfirmed> {
    return this.confirmEmailLink.execute(body);
  }

  @Public()
  @ApiOperation({ summary: 'Send a password reset link (customer)', description: 'Answers the same whether or not the account exists, so it can\'t be used to find accounts.' })
  @Post('customer/forgot-password')
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiResponse({ status: 202, description: 'Same answer whether or not an account confirmed this email; if one did, a reset link is on its way' })
  async forgotPassword(@Body({ schema: ForgotPasswordRequest }) body: ForgotPasswordRequest): Promise<void> {
    await this.forgotPasswordFor.execute('customer', body);
  }

  @Public()
  @ApiOperation({ summary: 'Send a password reset link (staff)', description: 'Answers the same whether or not the account exists, so it can\'t be used to find accounts.' })
  @Post('staff/forgot-password')
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiResponse({ status: 202, description: 'Same answer whether or not a staff account confirmed this email; if one did, a reset link (to /provider) is on its way' })
  async forgotPasswordStaff(@Body({ schema: ForgotPasswordRequest }) body: ForgotPasswordRequest): Promise<void> {
    await this.forgotPasswordFor.execute('staff', body);
  }

  @Public()
  @ApiOperation({ summary: 'Whose account a reset link is for (email masked)', description: 'Leaves the link unused. The app shows the masked email before a password is chosen and warns when another account is logged in.' })
  @Post('reset-password/preview')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'The link works: its account id and masked email', standardSchema: ResetLinkPreview })
  @ApiResponse({ status: 401, description: 'EMAIL_LINK_EXPIRED: ask for a new link' })
  previewResetPassword(@Body({ schema: ResetLinkPreviewRequest }) body: ResetLinkPreviewRequest): Promise<ResetLinkPreview> {
    return this.previewResetLink.execute(body);
  }

  @Public()
  @ApiOperation({ summary: 'Set a new password with the token from the reset link', description: 'Logs every other device out and logs this one in.' })
  @Post('reset-password')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'New password set; every other device is logged out and this one is logged in', standardSchema: AuthSession })
  @ApiResponse({ status: 401, description: 'EMAIL_LINK_EXPIRED: ask for a new link' })
  resetPassword(@Body({ schema: ResetPasswordRequest }) body: ResetPasswordRequest): Promise<AuthSession> {
    return this.resetPasswordWith.execute(body);
  }
}
