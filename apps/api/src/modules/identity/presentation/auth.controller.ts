import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  ResendVerificationCodeRequest,
  SignUpRequest,
  SignUpResponse,
  VerificationSent,
  VerifyPhoneRequest,
  VerifyPhoneResponse,
} from '@sernus/contracts';
import { ResendVerificationCodeUseCase } from '../application/resend-verification-code.use-case.js';
import { SignUpCustomerUseCase } from '../application/sign-up-customer.use-case.js';
import { VerifyPhoneUseCase } from '../application/verify-phone.use-case.js';

const MINUTE = 60_000;

/**
 * Customer sign-up and phone verification (C08). Codes cost money, so code-sending routes
 * are throttled per client IP on top of the per-account limits in the domain.
 */
@ApiTags('auth')
@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(
    private readonly signUpCustomer: SignUpCustomerUseCase,
    private readonly verifyPhone: VerifyPhoneUseCase,
    private readonly resendCode: ResendVerificationCodeUseCase,
  ) {}

  @Post('customer/sign-up')
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiResponse({ status: 201, description: 'Account created, code sent', standardSchema: SignUpResponse })
  signUp(@Body({ schema: SignUpRequest }) body: SignUpRequest): Promise<SignUpResponse> {
    return this.signUpCustomer.execute(body);
  }

  @Post('phone-verification/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'Phone verified, account active', standardSchema: VerifyPhoneResponse })
  verify(@Body({ schema: VerifyPhoneRequest }) body: VerifyPhoneRequest): Promise<VerifyPhoneResponse> {
    return this.verifyPhone.execute(body);
  }

  @Post('phone-verification/resend')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'New code sent', standardSchema: VerificationSent })
  resend(@Body({ schema: ResendVerificationCodeRequest }) body: ResendVerificationCodeRequest): Promise<VerificationSent> {
    return this.resendCode.execute(body);
  }
}
