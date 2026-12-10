import { Inject, Injectable } from '@nestjs/common';
import type { VerificationChannel, VerificationPurpose, VerificationSent } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId, RuleViolationError } from '../../../shared/domain/index.js';
import type { User } from '../domain/user.js';
import { assertCanSendCode, RESEND_COOLDOWN_MS, VerificationCode } from '../domain/verification-code.js';
import { CODE_GENERATOR, type CodeGenerator } from './ports/code-generator.port.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';
import { VERIFICATION_SENDER, type VerificationSender } from './ports/verification-sender.port.js';

const HOUR_MS = 60 * 60_000;

/**
 * Sends a new code (WhatsApp, falling back to SMS; or only the channel the user picked) after
 * checking the send limits. Returns the code for the caller to save with the user: nothing is
 * saved when no channel delivered it.
 */
@Injectable()
export class VerificationCodeIssuer {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(VERIFICATION_SENDER) private readonly sender: VerificationSender,
    @Inject(CODE_GENERATOR) private readonly codes: CodeGenerator,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** `to` defaults to the account's phone; a phone change sends to the new number. */
  async issue(
    user: User,
    purpose: VerificationPurpose,
    { channel, to }: { channel?: VerificationChannel; to?: string } = {},
  ): Promise<{ code: VerificationCode; sent: VerificationSent }> {
    const now = this.clock.now();
    const recent = await this.accounts.codesSince(user.id, purpose, new Date(now.getTime() - HOUR_MS));
    assertCanSendCode(recent, now);

    const { locale } = user.props();
    const phone = to ?? user.props().phone;
    if (!phone) throw new Error('No phone to send a code to');
    const plain = this.codes.generate();
    const code = VerificationCode.issue({ id: newId(), userId: user.id, purpose, phone, channel: channel ?? 'whatsapp', code: plain, now });

    const channels: VerificationChannel[] = channel ? [channel] : ['whatsapp', 'sms'];
    for (const attempt of channels) {
      if (await this.sender.send({ to: phone, code: plain, channel: attempt, purpose, locale })) {
        code.sentVia(attempt);
        const { expiresAt, createdAt } = code.props();
        return {
          code,
          sent: {
            channel: attempt,
            expiresAt: expiresAt.toISOString(),
            resendAvailableAt: new Date(createdAt.getTime() + RESEND_COOLDOWN_MS).toISOString(),
          },
        };
      }
    }
    throw new RuleViolationError('VERIFICATION_SEND_FAILED', 'The code could not be sent');
  }
}
