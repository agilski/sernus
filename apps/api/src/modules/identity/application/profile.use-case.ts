import { Inject, Injectable } from '@nestjs/common';
import type { Profile, UpdateProfileRequest } from '@sernus/contracts';
import type { CustomerWarningRecord, User } from '../domain/user.js';
import { activeUser } from './active-user.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/** How many of Sernus's warnings the profile shows. */
export const PROFILE_WARNINGS = 20;

export const toProfile = (user: User, warnings: readonly CustomerWarningRecord[]): Profile => {
  const { id, kind, name, phone, email, emailConfirmedAt, pendingEmail, locale, ban } = user.props();
  // `/user` routes are for customer and staff accounts (the auth guard keeps admins out).
  if (phone === null) throw new Error('A Sernus admin account has no app profile');
  return {
    userId: id,
    kind,
    name,
    phone,
    email,
    emailConfirmed: emailConfirmedAt !== null,
    pendingEmail,
    locale,
    ban: ban && { reason: ban.reason, note: ban.note, at: ban.at.toISOString() },
    warnings: warnings.map((w) => ({ id: w.id, reason: w.reason, note: w.note, at: w.at.toISOString() })),
  };
};

/** The profile with the customer's warnings (staff have none). */
export const profileOf = async (accounts: UserAccountRepository, user: User): Promise<Profile> =>
  toProfile(user, user.props().kind === 'customer' ? await accounts.warningsOf(user.id, PROFILE_WARNINGS) : []);

/** `GET /user`: Profile → Account details (CA-14 reminder from `emailConfirmed`). */
@Injectable()
export class GetProfileUseCase {
  constructor(@Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository) {}

  async execute(userId: string): Promise<Profile> {
    return profileOf(this.accounts, await activeUser(this.accounts, userId));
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
    return profileOf(this.accounts, user);
  }
}
