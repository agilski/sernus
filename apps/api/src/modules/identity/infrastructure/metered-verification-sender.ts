import type { Counter, Meter } from '@opentelemetry/api';
import type { VerificationMessage, VerificationSender } from '../application/ports/verification-sender.port.js';

/**
 * Wraps the real sender: counts `sernus.verification_code.sends` by channel, purpose and
 * result (the "verification codes failing" alert), and turns an adapter error into `false`
 * so the caller falls back to SMS. Never records the number or the code.
 */
export class MeteredVerificationSender implements VerificationSender {
  readonly #sends: Counter;

  constructor(
    private readonly inner: VerificationSender,
    meter: Meter,
  ) {
    this.#sends = meter.createCounter('sernus.verification_code.sends', {
      description: 'Verification codes handed to WhatsApp or SMS',
    });
  }

  async send(message: VerificationMessage): Promise<boolean> {
    const sent = await this.inner.send(message).catch(() => false);
    this.#sends.add(1, { channel: message.channel, purpose: message.purpose, result: sent ? 'sent' : 'failed' });
    return sent;
  }
}
