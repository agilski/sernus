import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  AuthSession,
  CurrentSession,
  LogInRequest,
  RefreshTokenRequest,
  ResendVerificationCodeRequest,
  SignUpRequest,
  SignUpResponse,
  VerificationSent,
  VerifyPhoneRequest,
  VerifyPhoneResponse,
} from '@sernus/contracts';
import { CurrentUser, Public, type AuthUser } from '../../../shared/presentation/auth.js';
import { LogInUseCase } from '../application/log-in.use-case.js';
import { LogOutAllUseCase, LogOutUseCase } from '../application/log-out.use-case.js';
import { RefreshSessionUseCase } from '../application/refresh-session.use-case.js';
import { ResendVerificationCodeUseCase } from '../application/resend-verification-code.use-case.js';
import { SignUpCustomerUseCase } from '../application/sign-up-customer.use-case.js';
import { VerifyPhoneUseCase } from '../application/verify-phone.use-case.js';

const MINUTE = 60_000;

/**
 * Customer sign-up and phone verification, log in, refresh and log out (C08), all public, plus
 * `GET /auth/session` behind the auth guard. Codes cost money
 * and passwords can be guessed, so these routes are throttled per client IP on top of the
 * per-account limits in the domain.
 */
@ApiTags('auth')
@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(
    private readonly signUpCustomer: SignUpCustomerUseCase,
    private readonly verifyPhone: VerifyPhoneUseCase,
    private readonly resendCode: ResendVerificationCodeUseCase,
    private readonly logInUser: LogInUseCase,
    private readonly refreshSession: RefreshSessionUseCase,
    private readonly logOutDevice: LogOutUseCase,
    private readonly logOutEverywhere: LogOutAllUseCase,
  ) {}

  @Public()
  @Post('customer/sign-up')
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiResponse({ status: 201, description: 'Account created, code sent', standardSchema: SignUpResponse })
  signUp(@Body({ schema: SignUpRequest }) body: SignUpRequest): Promise<SignUpResponse> {
    return this.signUpCustomer.execute(body);
  }

  @Public()
  @Post('phone-verification/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'Phone verified, account active', standardSchema: VerifyPhoneResponse })
  verify(@Body({ schema: VerifyPhoneRequest }) body: VerifyPhoneRequest): Promise<VerifyPhoneResponse> {
    return this.verifyPhone.execute(body);
  }

  @Public()
  @Post('phone-verification/resend')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'New code sent', standardSchema: VerificationSent })
  resend(@Body({ schema: ResendVerificationCodeRequest }) body: ResendVerificationCodeRequest): Promise<VerificationSent> {
    return this.resendCode.execute(body);
  }

  @Public()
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
  @Post('log-out')
  @HttpCode(204)
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @ApiResponse({ status: 204, description: 'This device is logged out' })
  logOut(@Body({ schema: RefreshTokenRequest }) body: RefreshTokenRequest): Promise<void> {
    return this.logOutDevice.execute(body);
  }

  @Public()
  @Post('log-out-all')
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 204, description: 'Every device of the account is logged out' })
  @ApiResponse({ status: 401, description: 'SESSION_ENDED: the token no longer works' })
  logOutAll(@Body({ schema: RefreshTokenRequest }) body: RefreshTokenRequest): Promise<void> {
    return this.logOutEverywhere.execute(body);
  }

  @Get('session')
  @ApiBearerAuth()
  @ApiResponse({ status: 200, description: 'The access token works and its session is active', standardSchema: CurrentSession })
  @ApiResponse({ status: 401, description: 'UNAUTHENTICATED, ACCESS_TOKEN_EXPIRED (refresh, then retry) or SESSION_ENDED (log in again)' })
  session(@CurrentUser() user: AuthUser): CurrentSession {
    return { userId: user.userId, kind: user.kind };
  }
}
