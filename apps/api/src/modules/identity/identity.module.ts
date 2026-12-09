import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.js';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { METER, type Meter } from '../../shared/infrastructure/metrics/metrics.module.js';
import { CODE_GENERATOR } from './application/ports/code-generator.port.js';
import { PASSWORD_HASHER } from './application/ports/password-hasher.port.js';
import { USER_ACCOUNT_REPOSITORY } from './application/ports/user-account.repository.js';
import { VERIFICATION_SENDER } from './application/ports/verification-sender.port.js';
import { ResendVerificationCodeUseCase } from './application/resend-verification-code.use-case.js';
import { SignUpCustomerUseCase } from './application/sign-up-customer.use-case.js';
import { VerificationCodeIssuer } from './application/verification-code-issuer.js';
import { VerifyPhoneUseCase } from './application/verify-phone.use-case.js';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher.js';
import { LoggingVerificationSender } from './infrastructure/logging-verification-sender.js';
import { MeteredVerificationSender } from './infrastructure/metered-verification-sender.js';
import { PrismaUserAccountRepository } from './infrastructure/prisma-user-account.repository.js';
import { createCodeGenerator } from './infrastructure/random-code-generator.js';
import { AuthController } from './presentation/auth.controller.js';

/**
 * Identity bounded context.
 * Owns: users (customer and staff accounts, phone + password), verification codes (WhatsApp
 *   with SMS fallback); later sessions, email links, lockouts, push tokens, saved addresses
 *   and providers.
 * Publishes: UserRegistered, PhoneVerified (outbox).
 * Postgres schema: identity.* (no other module reads these tables).
 *
 * Layers:
 *   domain/          entities, value objects, domain events — no NestJS imports
 *   application/     use cases and ports (interfaces) the domain needs
 *   infrastructure/  Prisma repositories and adapters implementing those ports
 *   presentation/    HTTP controllers and WebSocket gateways
 */
@Module({
  controllers: [AuthController],
  providers: [
    SignUpCustomerUseCase,
    VerifyPhoneUseCase,
    ResendVerificationCodeUseCase,
    VerificationCodeIssuer,
    { provide: CLOCK, useValue: systemClock },
    { provide: USER_ACCOUNT_REPOSITORY, useClass: PrismaUserAccountRepository },
    { provide: PASSWORD_HASHER, useClass: Argon2PasswordHasher },
    {
      provide: CODE_GENERATOR,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => createCodeGenerator(config.get('VERIFICATION_DEV_CODE', { infer: true })),
    },
    {
      // WhatsApp/SMS provider not chosen yet (decisions.md → Open decisions): logging stand-in.
      provide: VERIFICATION_SENDER,
      inject: [METER],
      useFactory: (meter: Meter) => new MeteredVerificationSender(new LoggingVerificationSender(), meter),
    },
  ],
  exports: [],
})
export class IdentityModule {}
