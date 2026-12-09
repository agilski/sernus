import type { UserKind, VerificationPurpose } from '@sernus/contracts';
import type { DomainEvent } from '../../src/shared/domain/index.js';
import type { Clock } from '../../src/shared/application/clock.js';
import type { CodeGenerator } from '../../src/modules/identity/application/ports/code-generator.port.js';
import type { PasswordHasher } from '../../src/modules/identity/application/ports/password-hasher.port.js';
import type { UserAccountRepository } from '../../src/modules/identity/application/ports/user-account.repository.js';
import type {
  VerificationMessage,
  VerificationSender,
} from '../../src/modules/identity/application/ports/verification-sender.port.js';
import { User } from '../../src/modules/identity/domain/user.js';
import { VerificationCode } from '../../src/modules/identity/domain/verification-code.js';

/** In-memory UserAccountRepository: stores snapshots, so tests see only what was saved. */
export class InMemoryUserAccounts implements UserAccountRepository {
  readonly users = new Map<string, ReturnType<User['props']>>();
  readonly codes = new Map<string, ReturnType<VerificationCode['props']>>();
  readonly outbox: DomainEvent[] = [];

  add(user: User, ...codes: VerificationCode[]): this {
    this.users.set(user.id, user.props());
    for (const code of codes) this.codes.set(code.id, code.props());
    return this;
  }

  async findById(id: string) {
    const props = this.users.get(id);
    return props ? User.restore(props) : null;
  }

  async findBySignUpToken(tokenHash: string) {
    const props = [...this.users.values()].find((u) => u.signUpTokenHash === tokenHash);
    return props ? User.restore(props) : null;
  }

  async findByPhone(kind: UserKind, phone: string) {
    const props = [...this.users.values()].find((u) => u.kind === kind && u.phone === phone);
    return props ? User.restore(props) : null;
  }

  async isEmailTakenByActive(kind: UserKind, email: string, exceptUserId: string) {
    return [...this.users.values()].some(
      (u) => u.kind === kind && u.email === email && u.id !== exceptUserId && u.phoneVerifiedAt !== null,
    );
  }

  #codesFor(userId: string, purpose: VerificationPurpose) {
    return [...this.codes.values()]
      .filter((c) => c.userId === userId && c.purpose === purpose)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async latestCode(userId: string, purpose: VerificationPurpose) {
    const props = this.#codesFor(userId, purpose)[0];
    return props ? VerificationCode.restore(props) : null;
  }

  async codesSince(userId: string, purpose: VerificationPurpose, since: Date) {
    return this.#codesFor(userId, purpose)
      .filter((c) => c.createdAt > since)
      .map((props) => VerificationCode.restore(props));
  }

  async save(user: User, code?: VerificationCode) {
    this.users.set(user.id, user.props());
    if (code) this.codes.set(code.id, code.props());
    this.outbox.push(...user.pullEvents());
  }
}

/** Records messages; channels listed in `failing` refuse them. */
export class FakeVerificationSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  readonly failing = new Set<VerificationMessage['channel']>();

  async send(message: VerificationMessage) {
    if (this.failing.has(message.channel)) return false;
    this.sent.push(message);
    return true;
  }

  lastCodeTo(phone: string): string | undefined {
    return [...this.sent].reverse().find((m) => m.to === phone)?.code;
  }
}

export const fixedCodes = (...codes: string[]): CodeGenerator => {
  let i = 0;
  return { generate: () => codes[Math.min(i++, codes.length - 1)]! };
};

/** Not a real hash: tests only check it was used. */
export const fakeHasher: PasswordHasher = {
  hash: async (password) => `hashed:${password}`,
  verify: async (hash, password) => hash === `hashed:${password}`,
};

export class FakeClock implements Clock {
  constructor(private current: Date) {}
  now() {
    return this.current;
  }
  advanceMinutes(minutes: number) {
    this.current = new Date(this.current.getTime() + minutes * 60_000);
  }
}
