import { UnauthorizedError } from '../../../shared/domain/index.js';
import type { User } from '../domain/user.js';
import type { UserAccountRepository } from './ports/user-account.repository.js';

/** The logged-in user's account; gone (deleted) means the session is over. */
export const activeUser = async (accounts: UserAccountRepository, userId: string): Promise<User> => {
  const user = await accounts.findById(userId);
  if (!user?.isActive) throw new UnauthorizedError('SESSION_ENDED', 'Log in again');
  return user;
};
