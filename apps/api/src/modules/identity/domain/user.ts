import { normalizeIndonesianPhone, type Locale, type UserKind } from '@sernus/contracts';
import { AggregateRoot, RuleViolationError } from '../../../shared/domain/index.js';
import type { PhoneVerified, UserRegistered } from './events.js';

export interface UserProps {
  id: string;
  kind: UserKind;
  /** E.164, e.g. `+6281234567890`. */
  phone: string;
  name: string;
  /** Lower-case. Confirmed by link later; it blocks nothing. */
  email: string;
  passwordHash: string;
  locale: Locale;
  termsAcceptedAt: Date;
  /** Null until the sign-up code is accepted: the account is active only after that. */
  phoneVerifiedAt: Date | null;
  emailConfirmedAt: Date | null;
  /**
   * sha256 of the secret token handed to whoever started the current sign-up attempt. Verify
   * and resend need it, and a new attempt replaces it, so an attempt can only be finished by
   * the person who started it. Null once the phone is verified.
   */
  signUpTokenHash: string | null;
  createdAt: Date;
}

export interface SignUpDetails {
  name: string;
  email: string;
  passwordHash: string;
  locale: Locale;
  signUpTokenHash: string;
  now: Date;
}

/**
 * A customer or staff account (customer and staff accounts are separate, so one phone can
 * have both). Log in is phone + password; the phone is verified once with a code.
 */
export class User extends AggregateRoot {
  private constructor(private state: UserProps) {
    super();
  }

  static signUp(input: SignUpDetails & { id: string; kind: UserKind; phone: string }): User {
    if (normalizeIndonesianPhone(input.phone) !== input.phone) {
      throw new RuleViolationError('INVALID_PHONE', 'Phone must be an Indonesian mobile number in E.164');
    }
    return new User({
      id: input.id,
      kind: input.kind,
      phone: input.phone,
      name: input.name,
      email: input.email,
      passwordHash: input.passwordHash,
      locale: input.locale,
      termsAcceptedAt: input.now,
      phoneVerifiedAt: null,
      emailConfirmedAt: null,
      signUpTokenHash: input.signUpTokenHash,
      createdAt: input.now,
    });
  }

  static restore(props: UserProps): User {
    return new User({ ...props });
  }

  get id(): string {
    return this.state.id;
  }

  get isActive(): boolean {
    return this.state.phoneVerifiedAt !== null;
  }

  props(): UserProps {
    return { ...this.state };
  }

  /**
   * Signing up again with a phone whose account was never verified replaces its details:
   * nobody has proved they own the number yet, so nobody can hold it. The new attempt gets a
   * new token, so the earlier attempt can no longer verify the replaced details.
   */
  restartSignUp(details: SignUpDetails): void {
    if (this.isActive) {
      throw new RuleViolationError('PHONE_TAKEN', 'This phone already has an account');
    }
    this.state = {
      ...this.state,
      name: details.name,
      email: details.email,
      passwordHash: details.passwordHash,
      locale: details.locale,
      termsAcceptedAt: details.now,
      signUpTokenHash: details.signUpTokenHash,
    };
  }

  /** The sign-up code was accepted: the account becomes active. */
  verifyPhone(now: Date): void {
    if (this.isActive) {
      throw new RuleViolationError('PHONE_ALREADY_VERIFIED', 'This phone is already verified');
    }
    this.state = { ...this.state, phoneVerifiedAt: now, signUpTokenHash: null };
    this.raise({ type: 'PhoneVerified', occurredAt: now, payload: { userId: this.id, purpose: 'sign_up' } } satisfies PhoneVerified);
    this.raise({
      type: 'UserRegistered',
      occurredAt: now,
      payload: { userId: this.id, kind: this.state.kind, locale: this.state.locale },
    } satisfies UserRegistered);
  }
}
