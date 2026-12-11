import { Inject, Injectable } from '@nestjs/common';
import type { SignUpRequest, SignUpResponse } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId, RuleViolationError } from '../../../shared/domain/index.js';
import { User } from '../domain/user.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.port.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';
import { newSecretToken } from './secret-token.js';
import { VerificationCodeIssuer } from './verification-code-issuer.js';

/**
 * Sign-up for a customer (CA-03, CA-08) or a staff account (a business Owner, OB-01; invited
 * members join through their invite, roadmap 3.6): an unverified account plus a code to the phone.
 * Customer and staff accounts are separate, so one phone can have both. Returns a secret token for
 * this attempt (never the account id): verify and resend need it, and signing up again replaces
 * it, so nobody can finish someone else's attempt.
 */
@Injectable()
export class SignUpUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(PASSWORD_HASHER) private readonly passwords: PasswordHasher,
    private readonly issuer: VerificationCodeIssuer,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(kind: 'customer' | 'staff', request: SignUpRequest): Promise<SignUpResponse> {
    const existing = await this.accounts.findByPhone(kind, request.phone);
    if (existing?.isActive) throw new RuleViolationError('PHONE_TAKEN', 'This phone already has an account');

    const id = existing?.id ?? newId();
    const token = newSecretToken();
    const details = {
      name: request.name,
      email: request.email,
      passwordHash: await this.passwords.hash(request.password),
      locale: request.locale,
      signUpTokenHash: token.hash,
      now: this.clock.now(),
    };
    const user = existing ?? User.signUp({ ...details, id, kind, phone: request.phone });
    if (existing) existing.restartSignUp(details);

    const { code, sent } = await this.issuer.issue(user, 'sign_up');
    await this.accounts.save(user, code);
    return { verificationToken: token.token, verification: sent };
  }
}
