import type { UserKind, VerificationPurpose } from '@sernus/contracts';
import type { User } from '../../domain/user.js';
import type { VerificationCode } from '../../domain/verification-code.js';

/** Users and their verification codes (identity schema). */
export interface UserAccountRepository {
  findById(id: string): Promise<User | null>;
  /** The unverified user whose current sign-up attempt has this token hash. */
  findBySignUpToken(tokenHash: string): Promise<User | null>;
  findByPhone(kind: UserKind, phone: string): Promise<User | null>;
  /** Whether an active (phone-verified) account of this kind, other than `exceptUserId`, has the email. */
  isEmailTakenByActive(kind: UserKind, email: string, exceptUserId: string): Promise<boolean>;
  latestCode(userId: string, purpose: VerificationPurpose): Promise<VerificationCode | null>;
  codesSince(userId: string, purpose: VerificationPurpose, since: Date): Promise<VerificationCode[]>;
  /** Saves the user, the code and the user's pending events (to the outbox) in one transaction. */
  save(user: User, code?: VerificationCode): Promise<void>;
}

export const USER_ACCOUNT_REPOSITORY = Symbol('UserAccountRepository');
