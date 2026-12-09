import { RuleViolationError } from '../../../shared/domain/index.js';
import type { User } from '../domain/user.js';
import type { UserAccountRepository } from './ports/user-account.repository.js';
import { hashSignUpToken } from './sign-up-token.js';

/**
 * The unverified account a sign-up token belongs to. A token that a later sign-up replaced,
 * or whose sign-up already finished, gets SIGN_UP_EXPIRED: the app sends the person back to
 * sign-up. The answer is the same in every case, so it tells nobody whether a phone has an account.
 */
export const signUpAttempt = async (accounts: UserAccountRepository, token: string): Promise<User> => {
  const user = await accounts.findBySignUpToken(hashSignUpToken(token));
  if (!user || user.isActive) throw new RuleViolationError('SIGN_UP_EXPIRED', 'Sign up again');
  return user;
};
