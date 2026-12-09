import { Inject, Injectable } from '@nestjs/common';
import type { VerifyPhoneRequest, VerifyPhoneResponse } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { RuleViolationError } from '../../../shared/domain/index.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';
import { signUpAttempt } from './sign-up-attempt.js';

/** The sign-up code (CA-05 to CA-07): the right one activates the account. */
@Injectable()
export class VerifyPhoneUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ verificationToken, code: given }: VerifyPhoneRequest): Promise<VerifyPhoneResponse> {
    const user = await signUpAttempt(this.accounts, verificationToken);
    const code = await this.accounts.latestCode(user.id, 'sign_up');
    if (!code) throw new RuleViolationError('VERIFICATION_CODE_EXPIRED', 'Ask for a new code');

    const now = this.clock.now();
    const result = code.attempt(given, now);
    if (!result.ok) {
      await this.accounts.save(user, code);
      throw result.error;
    }

    const { kind, email } = user.props();
    if (await this.accounts.isEmailTakenByActive(kind, email, user.id)) {
      throw new RuleViolationError('EMAIL_TAKEN', 'This email already has an account');
    }

    user.verifyPhone(now);
    await this.accounts.save(user, code);
    return { userId: user.id, phoneVerifiedAt: now.toISOString() };
  }
}
