import type { VerificationChannel, VerificationPurpose } from '@sernus/contracts';
import { VerificationCode } from '../../src/modules/identity/domain/verification-code.js';

const NOW = new Date('2026-12-10T03:00:00.000Z');

/** Test data for verification codes: `aVerificationCode().withCode('123456').build()` is fresh, unused, sent by WhatsApp. */
export class VerificationCodeBuilder {
  #id = '0193b6f2-7c1e-7000-8000-00000000c001';
  #userId = '0193b6f2-7c1e-7000-8000-00000000a001';
  #purpose: VerificationPurpose = 'sign_up';
  #phone = '+6281234567890';
  #channel: VerificationChannel = 'whatsapp';
  #code = '123456';
  #issuedAt = NOW;

  withId(id: string): this {
    this.#id = id;
    return this;
  }

  forUser(userId: string): this {
    this.#userId = userId;
    return this;
  }

  withCode(code: string): this {
    this.#code = code;
    return this;
  }

  issuedAt(at: Date): this {
    this.#issuedAt = at;
    return this;
  }

  sentBy(channel: VerificationChannel): this {
    this.#channel = channel;
    return this;
  }

  build(): VerificationCode {
    return VerificationCode.issue({
      id: this.#id,
      userId: this.#userId,
      purpose: this.#purpose,
      phone: this.#phone,
      channel: this.#channel,
      code: this.#code,
      now: this.#issuedAt,
    });
  }
}

export const aVerificationCode = () => new VerificationCodeBuilder();
