import type { Locale, UserKind } from '@sernus/contracts';
import { User, type UserProps } from '../../src/modules/identity/domain/user.js';

const NOW = new Date('2026-12-10T03:00:00.000Z');

/**
 * Test data for identity users: `aUser().build()` is an unverified customer;
 * `aUser().verified().build()` an active one. Every field has a valid default.
 */
export class UserBuilder {
  #props: UserProps = {
    id: '0193b6f2-7c1e-7000-8000-00000000a001',
    kind: 'customer',
    phone: '+6281234567890',
    name: 'Siti Rahma',
    email: 'siti@example.com',
    passwordHash: '$argon2id$test-hash',
    locale: 'en',
    termsAcceptedAt: NOW,
    phoneVerifiedAt: null,
    emailConfirmedAt: null,
    pendingEmail: null,
    signUpTokenHash: null,
    failedLogIns: 0,
    logInLockedUntil: null,
    ban: null,
    createdAt: NOW,
  };

  withId(id: string): this {
    this.#props.id = id;
    return this;
  }

  withKind(kind: UserKind): this {
    this.#props.kind = kind;
    return this;
  }

  withPhone(phone: string): this {
    this.#props.phone = phone;
    return this;
  }

  withName(name: string): this {
    this.#props.name = name;
    return this;
  }

  withEmail(email: string): this {
    this.#props.email = email;
    return this;
  }

  withLocale(locale: Locale): this {
    this.#props.locale = locale;
    return this;
  }

  withSignUpTokenHash(hash: string): this {
    this.#props.signUpTokenHash = hash;
    return this;
  }

  verified(at: Date = NOW): this {
    this.#props.phoneVerifiedAt = at;
    return this;
  }

  emailConfirmed(at: Date = NOW): this {
    this.#props.emailConfirmedAt = at;
    return this;
  }

  props(): UserProps {
    return { ...this.#props };
  }

  build(): User {
    return User.restore(this.props());
  }
}

export const aUser = () => new UserBuilder();
