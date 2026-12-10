import { Inject, Injectable } from '@nestjs/common';
import type { ResendVerificationCodeRequest, VerificationSent } from '@sernus/contracts';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';
import { signUpAttempt } from './sign-up-attempt.js';
import { VerificationCodeIssuer } from './verification-code-issuer.js';

/** "Resend code" and "Send by SMS" on the verify screen (CA-04, CA-06). */
@Injectable()
export class ResendVerificationCodeUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    private readonly issuer: VerificationCodeIssuer,
  ) {}

  async execute({ verificationToken, channel }: ResendVerificationCodeRequest): Promise<VerificationSent> {
    const user = await signUpAttempt(this.accounts, verificationToken);
    const { code, sent } = await this.issuer.issue(user, 'sign_up', { channel });
    await this.accounts.save(user, code);
    return sent;
  }
}
