import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AdminLogInRequest, AuthSession, ForgotPasswordRequest } from '@sernus/contracts';
import { Public } from '../../../shared/presentation/auth.js';
import { AdminLogInUseCase } from '../application/admin-log-in.use-case.js';
import { ForgotPasswordUseCase } from '../application/forgot-password.use-case.js';

const MINUTE = 60_000;

/**
 * Sernus admin log in and forgot password (SA-01). Refresh, log out and the reset link use the
 * shared `/auth` routes; an admin token works only on `@AdminRoute()` routes.
 */
@ApiTags('auth')
@Controller('auth/admin')
export class AdminAuthController {
  constructor(
    private readonly logInAdmin: AdminLogInUseCase,
    private readonly forgotPasswordFor: ForgotPasswordUseCase,
  ) {}

  @Public()
  @ApiOperation({ summary: 'Log in as Sernus admin' })
  @Post('log-in')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'Logged in; recorded in the admin log', standardSchema: AuthSession })
  @ApiResponse({ status: 401, description: 'INVALID_CREDENTIALS' })
  @ApiResponse({ status: 422, description: 'LOG_IN_LOCKED (details.retryAt)' })
  logIn(@Body({ schema: AdminLogInRequest }) body: AdminLogInRequest): Promise<AuthSession> {
    return this.logInAdmin.execute(body);
  }

  @Public()
  @ApiOperation({ summary: 'Send a password reset link (Sernus admin)', description: 'Answers the same whether or not the account exists.' })
  @Post('forgot-password')
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiResponse({ status: 202, description: 'Same answer whether or not the email is an admin; if it is, a reset link is on its way' })
  async forgotPassword(@Body({ schema: ForgotPasswordRequest }) body: ForgotPasswordRequest): Promise<void> {
    await this.forgotPasswordFor.execute('admin', body);
  }
}
