import { Inject, Injectable } from '@nestjs/common';
import type { Locale } from '@sernus/contracts';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/**
 * What other modules may ask identity about accounts (exported by IdentityModule): display names
 * for team lists and the Sernus review, and the language server-sent text is written in. A deleted
 * or unknown account has no name.
 */
@Injectable()
export class AccountDirectory {
  constructor(@Inject(USER_ACCOUNT_REPOSITORY) private readonly users: UserAccountRepository) {}

  async namesOf(userIds: readonly string[]): Promise<Map<string, string | null>> {
    const unique = [...new Set(userIds)];
    const users = await Promise.all(unique.map((id) => this.users.findById(id)));
    return new Map(unique.map((id, i) => [id, users[i]?.props().name || null]));
  }

  /** Each account's saved language (notifications, push); English for an unknown account. */
  async localesOf(userIds: readonly string[]): Promise<Map<string, Locale>> {
    const unique = [...new Set(userIds)];
    const users = await Promise.all(unique.map((id) => this.users.findById(id)));
    return new Map(unique.map((id, i) => [id, users[i]?.props().locale ?? 'en']));
  }
}
