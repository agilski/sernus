import { Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, type JwtModuleOptions } from '@nestjs/jwt';
import type { Env } from '../../config/env.js';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { METER, type Meter } from '../../shared/infrastructure/metrics/metrics.module.js';
import { OutboxHandlers } from '../../shared/infrastructure/outbox/outbox-handlers.js';
import { PushDevices } from './application/push-devices.js';
import { AccountDirectory } from './application/account-directory.js';
import { CustomerDirectory } from './application/customer-directory.js';
import { SAVED_PROVIDER_REPOSITORY } from './application/ports/saved-provider.repository.js';
import { PrismaSavedProviderRepository } from './infrastructure/prisma-saved-provider.repository.js';
import { ConfirmEmailUseCase } from './application/confirm-email.use-case.js';
import { ForgotPasswordUseCase } from './application/forgot-password.use-case.js';
import { GetCurrentSessionUseCase } from './application/get-current-session.use-case.js';
import { EMAIL_LINK_REPOSITORY } from './application/ports/email-link.repository.js';
import { EMAIL_SENDER } from './application/ports/email-sender.port.js';
import { RequestEmailConfirmationUseCase } from './application/request-email-confirmation.use-case.js';
import { PreviewResetLinkUseCase, ResetPasswordUseCase } from './application/reset-password.use-case.js';
import { SendEmailLinkUseCase } from './application/send-email-link.use-case.js';
import type { EmailLinkPurpose } from './domain/email-link.js';
import { LoggingEmailSender } from './infrastructure/email/logging-email-sender.js';
import { PrismaEmailLinkRepository } from './infrastructure/prisma-email-link.repository.js';
import { SessionStatus } from './application/session-status.js';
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
import { SignUpUseCase } from './application/sign-up.use-case.js';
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
import { ProfileController } from './presentation/profile.controller.js';
import { AdminAuthController } from './presentation/admin-auth.controller.js';
import { AdminLogInUseCase } from './application/admin-log-in.use-case.js';
import { CreateAdminUseCase } from './application/create-admin.use-case.js';
import { ChangeEmailUseCase } from './application/change-email.use-case.js';
import { ChangePasswordUseCase } from './application/change-password.use-case.js';
import { ConfirmPhoneChangeUseCase, RequestPhoneChangeUseCase } from './application/change-phone.use-case.js';
import { DeleteAccountUseCase } from './application/delete-account.use-case.js';
import { PasswordCheck } from './application/password-check.js';
import { GetProfileUseCase, UpdateProfileUseCase } from './application/profile.use-case.js';
import { PushTokensUseCase } from './application/push-tokens.use-case.js';
import { SavedAddressesUseCase } from './application/saved-addresses.use-case.js';
import { ACCOUNT_DELETION_CHECKS } from './application/ports/account-deletion-checks.port.js';
import { ADDRESS_BOOK_REPOSITORY } from './application/ports/address-book.repository.js';
import { PUSH_TOKEN_REPOSITORY } from './application/ports/push-token.repository.js';
import { ModuleAccountDeletionChecks } from './infrastructure/account-deletion-checks.js';
import { PrismaAddressBookRepository } from './infrastructure/prisma-address-book.repository.js';
import { PrismaPushTokenRepository } from './infrastructure/prisma-push-token.repository.js';
import { AccountSupportUseCase } from './application/account-support.js';
import { SendEmailChangeNoticeUseCase } from './application/send-email-change-notice.use-case.js';
import { EMAIL_CHANGE_NOTICE_REPOSITORY } from './application/ports/email-change-notice.repository.js';
import { PrismaEmailChangeNoticeRepository } from './infrastructure/prisma-email-change-notice.repository.js';
import { AdminAccountsController } from './presentation/admin-accounts.controller.js';

/**
 * Identity bounded context.
 * Owns: users (customer, staff and Sernus admin accounts, phone + password, log-in lockout, profile, deletion),
 *   verification codes (WhatsApp with SMS fallback), sessions and rotating refresh tokens, email
 *   links (confirm email, reset password), email change notices, push tokens (one per session), saved addresses and saved
 *   providers (the heart; org ids from providers, no foreign key).
 * Publishes: UserRegistered, PhoneVerified, EmailConfirmationRequested, PasswordResetRequested,
 *   UserDeleted, EmailChangedBySupport (outbox).
 * Reacts to: its own UserRegistered / EmailConfirmationRequested / PasswordResetRequested by
 *   emailing a confirmation or reset link (worker, `identity.send-email-link`), and its own
 *   EmailChangedBySupport by telling the old address (`identity.send-email-change-notice`).
 * Sernus admin: account support at /admin/accounts (13.3), each action in the admin log.
 * Exports: AccountDirectory (display names for team lists and the Sernus review) and
 *   CustomerDirectory (a customer's own saved address, their saved providers). Asks
 *   MEMBERSHIP_LOOKUP (filled in by providers) whether a staff account is still in a team.
 * Provides: the global auth guard (access token + session checked on every request); routes use
 *   `@Public()`, `@PublicWithUser()`, `@AccountKind()`, `@CurrentUser()` and `@OptionalUser()` from shared/presentation/auth.ts.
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
  controllers: [AuthController, AdminAuthController, AdminAccountsController, ProfileController],
  providers: [
    AccountDirectory,
    PushDevices,
    CustomerDirectory,
    { provide: SAVED_PROVIDER_REPOSITORY, useClass: PrismaSavedProviderRepository },
    SignUpUseCase,
    VerifyPhoneUseCase,
    ResendVerificationCodeUseCase,
    VerificationCodeIssuer,
    LogInUseCase,
    RefreshSessionUseCase,
    LogOutUseCase,
    LogOutAllUseCase,
    SessionIssuer,
    AuthenticateUseCase,
    SessionStatus,
    GetCurrentSessionUseCase,
    RequestEmailConfirmationUseCase,
    SendEmailLinkUseCase,
    ConfirmEmailUseCase,
    ForgotPasswordUseCase,
    ResetPasswordUseCase,
    PreviewResetLinkUseCase,
    PasswordCheck,
    AdminLogInUseCase,
    CreateAdminUseCase,
    GetProfileUseCase,
    UpdateProfileUseCase,
    ChangeEmailUseCase,
    ChangePasswordUseCase,
    RequestPhoneChangeUseCase,
    ConfirmPhoneChangeUseCase,
    DeleteAccountUseCase,
    SavedAddressesUseCase,
    PushTokensUseCase,
    AccountSupportUseCase,
    SendEmailChangeNoticeUseCase,
    { provide: EMAIL_CHANGE_NOTICE_REPOSITORY, useClass: PrismaEmailChangeNoticeRepository },
    { provide: ADDRESS_BOOK_REPOSITORY, useClass: PrismaAddressBookRepository },
    { provide: PUSH_TOKEN_REPOSITORY, useClass: PrismaPushTokenRepository },
    { provide: ACCOUNT_DELETION_CHECKS, useClass: ModuleAccountDeletionChecks },
    { provide: EMAIL_LINK_REPOSITORY, useClass: PrismaEmailLinkRepository },
    {
      // Email provider not chosen yet (decisions.md → Open decisions): logging stand-in.
      provide: EMAIL_SENDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => new LoggingEmailSender(config.get('WEB_APP_URL', { infer: true })),
    },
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
  exports: [AccountDirectory, CustomerDirectory, AuthenticateUseCase, SessionStatus, PushDevices],
})
export class IdentityModule implements OnModuleInit {
  constructor(
    private readonly handlers: OutboxHandlers,
    private readonly sendEmailLink: SendEmailLinkUseCase,
    private readonly sendEmailChangeNotice: SendEmailChangeNoticeUseCase,
  ) {}

  /** The worker sends email links for these events; the token is made there, never stored readable. */
  onModuleInit(): void {
    const purposes: Record<string, EmailLinkPurpose> = {
      UserRegistered: 'confirm_email',
      EmailConfirmationRequested: 'confirm_email',
      PasswordResetRequested: 'reset_password',
    };
    for (const [type, purpose] of Object.entries(purposes)) {
      this.handlers.on<{ userId: string | null }>(type, 'identity.send-email-link', async ({ eventId, payload }) => {
        // A forgot-password request for an email no account confirmed: nothing to send.
        if (payload.userId) await this.sendEmailLink.execute({ eventId, userId: payload.userId, purpose });
      });
    }
    this.handlers.on<{ userId: string; noticeId: string }>('EmailChangedBySupport', 'identity.send-email-change-notice', async ({ payload }) => {
      await this.sendEmailChangeNotice.execute(payload.noticeId);
    });
  }
}
