import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, type JwtModuleOptions } from '@nestjs/jwt';
import type { Env } from '../../config/env.js';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { METER, type Meter } from '../../shared/infrastructure/metrics/metrics.module.js';
import { AuthenticateUseCase } from './application/authenticate.use-case.js';
import { LogInUseCase } from './application/log-in.use-case.js';
import { LogOutAllUseCase, LogOutUseCase } from './application/log-out.use-case.js';
import { ACCESS_TOKEN_SIGNER } from './application/ports/access-token-signer.port.js';
import { CODE_GENERATOR } from './application/ports/code-generator.port.js';
import { PASSWORD_HASHER } from './application/ports/password-hasher.port.js';
import { SESSION_REPOSITORY } from './application/ports/session.repository.js';
import { USER_ACCOUNT_REPOSITORY } from './application/ports/user-account.repository.js';
import { VERIFICATION_SENDER } from './application/ports/verification-sender.port.js';
import { RefreshSessionUseCase } from './application/refresh-session.use-case.js';
import { ResendVerificationCodeUseCase } from './application/resend-verification-code.use-case.js';
import { SessionIssuer } from './application/session-issuer.js';
import { SignUpCustomerUseCase } from './application/sign-up-customer.use-case.js';
import { VerificationCodeIssuer } from './application/verification-code-issuer.js';
import { VerifyPhoneUseCase } from './application/verify-phone.use-case.js';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher.js';
import { JwtAccessTokenSigner } from './infrastructure/jwt-access-token-signer.js';
import { LoggingVerificationSender } from './infrastructure/logging-verification-sender.js';
import { MeteredVerificationSender } from './infrastructure/metered-verification-sender.js';
import { PrismaSessionRepository } from './infrastructure/prisma-session.repository.js';
import { PrismaUserAccountRepository } from './infrastructure/prisma-user-account.repository.js';
import { createCodeGenerator } from './infrastructure/random-code-generator.js';
import { AuthController } from './presentation/auth.controller.js';
import { AuthGuard } from './presentation/auth.guard.js';

/**
 * Identity bounded context.
 * Owns: users (customer and staff accounts, phone + password, log-in lockout), verification
 *   codes (WhatsApp with SMS fallback), sessions and rotating refresh tokens; later email links,
 *   push tokens, saved addresses and providers.
 * Publishes: UserRegistered, PhoneVerified (outbox).
 * Provides: the global auth guard (access token + session checked on every request); routes use
 *   `@Public()`, `@AccountKind()` and `@CurrentUser()` from shared/presentation/auth.ts.
 * Postgres schema: identity.* (no other module reads these tables).
 *
 * Layers:
 *   domain/          entities, value objects, domain events — no NestJS imports
 *   application/     use cases and ports (interfaces) the domain needs
 *   infrastructure/  Prisma repositories and adapters implementing those ports
 *   presentation/    HTTP controllers and WebSocket gateways
 */
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): JwtModuleOptions => ({
        secret: config.get('JWT_ACCESS_SECRET', { infer: true }),
        signOptions: {
          algorithm: 'HS256',
          expiresIn: config.get('JWT_ACCESS_TTL', { infer: true }) as NonNullable<JwtModuleOptions['signOptions']>['expiresIn'],
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    SignUpCustomerUseCase,
    VerifyPhoneUseCase,
    ResendVerificationCodeUseCase,
    VerificationCodeIssuer,
    LogInUseCase,
    RefreshSessionUseCase,
    LogOutUseCase,
    LogOutAllUseCase,
    SessionIssuer,
    AuthenticateUseCase,
    // Every HTTP route of every module needs a working access token unless it is @Public().
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: SESSION_REPOSITORY, useClass: PrismaSessionRepository },
    { provide: ACCESS_TOKEN_SIGNER, useClass: JwtAccessTokenSigner },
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
