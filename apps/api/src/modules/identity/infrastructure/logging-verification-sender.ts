import { Logger } from '@nestjs/common';
import type { VerificationMessage, VerificationSender } from '../application/ports/verification-sender.port.js';

/**
 * Stand-in until the WhatsApp/SMS provider is chosen (decisions.md → Open decisions): accepts
 * every message and logs that one was sent, never the number or the code. Use
 * VERIFICATION_DEV_CODE to know the code in development and staging.
 */
export class LoggingVerificationSender implements VerificationSender {
  readonly #logger = new Logger('VerificationSender');

  async send({ channel, purpose }: VerificationMessage): Promise<boolean> {
    this.#logger.log({ event: 'identity.verification_code_sent', channel, purpose, provider: 'none' });
    return true;
  }
}
