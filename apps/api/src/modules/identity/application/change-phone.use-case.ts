import { Inject, Injectable } from '@nestjs/common';
import type { ChangePhoneRequest, ConfirmPhoneChangeRequest, PhoneChanged, VerificationSent } from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { RuleViolationError } from '../../../shared/domain/index.js';
import { activeUser } from './active-user.js';
import { PasswordCheck } from './password-check.js';
import { SESSION_REPOSITORY, type SessionRepository } from './ports/session.repository.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';
import { VerificationCodeIssuer } from './verification-code-issuer.js';

const phoneTaken = () => new RuleViolationError('PHONE_TAKEN', 'This phone already has an account');

/**
 * Change the phone, step 1 (CA-15, PA-04): the password, then a code to the new number (same send
 * limits as sign-up). The phone changes only when that code is entered.
 */
@Injectable()
export class RequestPhoneChangeUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    private readonly passwordCheck: PasswordCheck,
    private readonly issuer: VerificationCodeIssuer,
  ) {}

  async execute(userId: string, { phone, password, channel }: ChangePhoneRequest): Promise<VerificationSent> {
    const user = await activeUser(this.accounts, userId);
    user.assertMayChangePhone();
    const { kind, phone: current } = user.props();
    if (phone === current) throw new RuleViolationError('PHONE_UNCHANGED', 'This is already your phone number');
    await this.passwordCheck.confirm(user, password);
    // Checked after the password, so only the account holder learns a number is taken.
    if ((await this.accounts.findByPhone(kind, phone))?.isActive) throw phoneTaken();
    const { code, sent } = await this.issuer.issue(user, 'change_phone', { channel, to: phone });
    await this.accounts.saveCode(code);
    return sent;
  }
}

/** Change the phone, step 2: the right code switches the number and logs out every other device. */
@Injectable()
export class ConfirmPhoneChangeUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ userId, sessionId }: AuthUser, { code: given }: ConfirmPhoneChangeRequest): Promise<PhoneChanged> {
    const user = await activeUser(this.accounts, userId);
    const code = await this.accounts.latestCode(userId, 'change_phone');
    if (!code) throw new RuleViolationError('PHONE_CHANGE_EXPIRED', 'Ask for a code to the new number first');

    const now = this.clock.now();
    const result = code.attempt(given, now);
    if (!result.ok) {
      await this.accounts.saveCode(code);
      throw result.error;
    }
    const { phone } = code.props();
    user.changePhone(phone, now);
    await this.accounts.savePhoneChange(user, code);
    await this.sessions.endOthers(userId, sessionId, 'phone_changed', now);
    return { phone };
  }
}
