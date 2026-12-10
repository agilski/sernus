import { Inject, Injectable } from '@nestjs/common';
import type { Profile, UpdateProfileRequest } from '@sernus/contracts';
import type { User } from '../domain/user.js';
import { activeUser } from './active-user.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

export const toProfile = (user: User): Profile => {
  const { id, kind, name, phone, email, emailConfirmedAt, pendingEmail, locale } = user.props();
  // `/user` routes are for customer and staff accounts (the auth guard keeps admins out).
  if (phone === null) throw new Error('A Sernus admin account has no app profile');
  return { userId: id, kind, name, phone, email, emailConfirmed: emailConfirmedAt !== null, pendingEmail, locale };
};

/** `GET /user`: Profile → Account details (CA-14 reminder from `emailConfirmed`). */
@Injectable()
export class GetProfileUseCase {
  constructor(@Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository) {}

  async execute(userId: string): Promise<Profile> {
    return toProfile(await activeUser(this.accounts, userId));
  }
}

/** Edit the name or the language (PA-04); the language is used for push and emails. */
@Injectable()
export class UpdateProfileUseCase {
  constructor(@Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository) {}

  async execute(userId: string, changes: UpdateProfileRequest): Promise<Profile> {
    const user = await activeUser(this.accounts, userId);
    user.editProfile(changes);
    await this.accounts.saveProfile(user);
    return toProfile(user);
  }
}
