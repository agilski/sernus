import { Inject, Injectable } from '@nestjs/common';
import { ADMIN_AUDIT_LOG, type AdminAuditLog } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId, RuleViolationError } from '../../../shared/domain/index.js';
import { User } from '../domain/user.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.port.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/**
 * Adds a Sernus admin (the admin command, run on the server; there is no admin sign-up). The
 * password arrives already checked against `AdminPassword` and is stored only as a hash.
 */
@Injectable()
export class CreateAdminUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(PASSWORD_HASHER) private readonly passwords: PasswordHasher,
    @Inject(ADMIN_AUDIT_LOG) private readonly audit: AdminAuditLog,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(input: { email: string; name: string; password: string }): Promise<{ adminId: string }> {
    if (await this.accounts.findByConfirmedEmail('admin', input.email)) {
      throw new RuleViolationError('ADMIN_EXISTS', 'An admin with this email already exists');
    }
    const now = this.clock.now();
    const admin = User.createAdmin({ id: newId(), email: input.email, name: input.name, passwordHash: await this.passwords.hash(input.password), now });
    await this.accounts.save(admin);
    await this.audit.record({ adminId: null, action: 'admin.created', targetType: 'admin', targetId: admin.id, at: now });
    return { adminId: admin.id };
  }
}
