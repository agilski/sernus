import { Inject, Injectable } from '@nestjs/common';
import type { SignUpRequest, SignUpResponse } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId, RuleViolationError } from '../../../shared/domain/index.js';
import { User } from '../domain/user.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.port.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';
import { newSignUpToken } from './sign-up-token.js';
import { VerificationCodeIssuer } from './verification-code-issuer.js';

/**
 * Customer sign-up (CA-03, CA-08): an unverified account plus a code to the phone. Returns a
 * secret token for this attempt (never the account id): verify and resend need it, and signing
 * up again replaces it, so nobody can finish someone else's attempt.
 */
@Injectable()
export class SignUpCustomerUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(PASSWORD_HASHER) private readonly passwords: PasswordHasher,
    private readonly issuer: VerificationCodeIssuer,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(request: SignUpRequest): Promise<SignUpResponse> {
    const existing = await this.accounts.findByPhone('customer', request.phone);
    if (existing?.isActive) throw new RuleViolationError('PHONE_TAKEN', 'This phone already has an account');

    const id = existing?.id ?? newId();
    if (await this.accounts.isEmailTakenByActive('customer', request.email, id)) {
      throw new RuleViolationError('EMAIL_TAKEN', 'This email already has an account');
    }

    const token = newSignUpToken();
    const details = {
      name: request.name,
      email: request.email,
      passwordHash: await this.passwords.hash(request.password),
      locale: request.locale,
      signUpTokenHash: token.hash,
      now: this.clock.now(),
    };
    const user = existing ?? User.signUp({ ...details, id, kind: 'customer', phone: request.phone });
    if (existing) existing.restartSignUp(details);

    const { code, sent } = await this.issuer.issue(user, 'sign_up');
    await this.accounts.save(user, code);
    return { verificationToken: token.token, verification: sent };
  }
}
