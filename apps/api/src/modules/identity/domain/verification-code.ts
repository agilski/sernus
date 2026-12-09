import { createHash, timingSafeEqual } from 'node:crypto';
import type { VerificationChannel, VerificationPurpose } from '@sernus/contracts';
import { RuleViolationError } from '../../../shared/domain/index.js';

const MINUTE = 60_000;
/** Product rules (docs/product.md → Accounts). */
export const CODE_TTL_MS = 10 * MINUTE;
export const MAX_WRONG_CODES = 5;
export const LOCKOUT_MS = 15 * MINUTE;
/** Each code costs Rp350–440: one a minute, five an hour at most (decisions.md, 2026-12-09). */
export const RESEND_COOLDOWN_MS = MINUTE;
export const MAX_CODES_PER_HOUR = 5;

export interface VerificationCodeProps {
  id: string;
  userId: string;
  purpose: VerificationPurpose;
  /** The number the code was sent to (the new one when changing the phone). */
  phone: string;
  channel: VerificationChannel;
  /** sha256 of `<id>:<code>`; the code itself is never stored. */
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  lockedUntil: Date | null;
  consumedAt: Date | null;
  createdAt: Date;
}

export type AttemptResult = { ok: true } | { ok: false; error: RuleViolationError };

const hash = (id: string, code: string) => createHash('sha256').update(`${id}:${code}`).digest('hex');

/** A 6-digit code sent by WhatsApp or SMS: 10 minutes, 5 wrong tries then a 15-minute pause. */
export class VerificationCode {
  private constructor(
    private state: VerificationCodeProps,
    /**
     * The tries and use the code had when it was read, or null for a new code. Saving checks the
     * stored row still matches, so parallel guesses can't each see "0 tries" and slip past the limit.
     */
    readonly loaded: Pick<VerificationCodeProps, 'attempts' | 'consumedAt'> | null = null,
  ) {}

  static issue(input: {
    id: string;
    userId: string;
    purpose: VerificationPurpose;
    phone: string;
    channel: VerificationChannel;
    code: string;
    now: Date;
  }): VerificationCode {
    if (!/^\d{6}$/.test(input.code)) throw new Error('A verification code is 6 digits');
    return new VerificationCode({
      id: input.id,
      userId: input.userId,
      purpose: input.purpose,
      phone: input.phone,
      channel: input.channel,
      codeHash: hash(input.id, input.code),
      expiresAt: new Date(input.now.getTime() + CODE_TTL_MS),
      attempts: 0,
      lockedUntil: null,
      consumedAt: null,
      createdAt: input.now,
    });
  }

  static restore(props: VerificationCodeProps): VerificationCode {
    return new VerificationCode({ ...props }, { attempts: props.attempts, consumedAt: props.consumedAt });
  }

  get id(): string {
    return this.state.id;
  }

  props(): VerificationCodeProps {
    return { ...this.state };
  }

  /** The adapter that actually delivered it (WhatsApp, or SMS after a fallback). */
  sentVia(channel: VerificationChannel): void {
    this.state = { ...this.state, channel };
  }

  /**
   * Tries a code. Returns the refusal instead of throwing, because a wrong try changes state
   * (attempts, lockout) that must be saved before the error reaches the client.
   */
  attempt(code: string, now: Date): AttemptResult {
    const { lockedUntil, consumedAt, expiresAt } = this.state;
    if (lockedUntil && now < lockedUntil) return { ok: false, error: locked(lockedUntil) };
    if (lockedUntil || consumedAt || now >= expiresAt) {
      return { ok: false, error: new RuleViolationError('VERIFICATION_CODE_EXPIRED', 'Ask for a new code') };
    }

    const given = Buffer.from(hash(this.state.id, code));
    if (timingSafeEqual(given, Buffer.from(this.state.codeHash))) {
      this.state = { ...this.state, consumedAt: now };
      return { ok: true };
    }

    const attempts = this.state.attempts + 1;
    if (attempts >= MAX_WRONG_CODES) {
      const until = new Date(now.getTime() + LOCKOUT_MS);
      this.state = { ...this.state, attempts, lockedUntil: until };
      return { ok: false, error: locked(until) };
    }
    this.state = { ...this.state, attempts };
    return {
      ok: false,
      error: new RuleViolationError('VERIFICATION_CODE_INVALID', 'Wrong code', { attemptsLeft: MAX_WRONG_CODES - attempts }),
    };
  }
}

const locked = (until: Date) =>
  new RuleViolationError('VERIFICATION_LOCKED', 'Too many wrong codes', { retryAt: until.toISOString() });

/**
 * Whether another code may be sent, given the codes sent for this user and purpose in the
 * last hour (any order). Throws the rule that says no.
 */
export const assertCanSendCode = (recent: readonly VerificationCode[], now: Date): void => {
  const sent = recent.map((code) => code.props()).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const latest = sent[0];
  if (!latest) return;

  if (latest.lockedUntil && now < latest.lockedUntil) throw locked(latest.lockedUntil);

  const cooldownEnds = new Date(latest.createdAt.getTime() + RESEND_COOLDOWN_MS);
  if (now < cooldownEnds) {
    throw new RuleViolationError('VERIFICATION_RESEND_TOO_SOON', 'Wait before asking for another code', {
      retryAt: cooldownEnds.toISOString(),
    });
  }

  const hourAgo = now.getTime() - 60 * MINUTE;
  const inLastHour = sent.filter((code) => code.createdAt.getTime() > hourAgo);
  if (inLastHour.length >= MAX_CODES_PER_HOUR) {
    const oldest = inLastHour[inLastHour.length - 1]!;
    throw new RuleViolationError('VERIFICATION_SEND_LIMIT', 'Too many codes this hour', {
      retryAt: new Date(oldest.createdAt.getTime() + 60 * MINUTE).toISOString(),
    });
  }
};
