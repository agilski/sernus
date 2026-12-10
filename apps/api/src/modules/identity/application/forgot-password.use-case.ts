import { Inject, Injectable } from '@nestjs/common';
import type { ForgotPasswordRequest, UserKind } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/**
 * Forgot password (CA-11, PA-03): if an active account of the kind confirmed this email, the worker
 * emails it a reset link. Answers nothing either way, and the send limits are applied quietly by
 * the worker, so the caller learns nothing about which emails have accounts.
 */
@Injectable()
export class ForgotPasswordUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(kind: UserKind, { email }: ForgotPasswordRequest): Promise<void> {
    const user = await this.accounts.findByConfirmedEmail(kind, email);
    if (!user?.isActive) return;
    user.requestPasswordReset(this.clock.now());
    await this.accounts.save(user);
  }
}
