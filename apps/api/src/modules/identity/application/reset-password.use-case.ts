import { Inject, Injectable } from '@nestjs/common';
import type { ResetPasswordRequest } from '@sernus/contracts';
import { ADMIN_AUDIT_LOG, type AdminAuditLog } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import { linkFor } from './email-link-token.js';
import { EMAIL_LINK_REPOSITORY, type EmailLinkRepository } from './ports/email-link.repository.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.port.js';
import { SESSION_REPOSITORY, type SessionRepository } from './ports/session.repository.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/**
 * Set a new password from a reset link (CA-11, CA-12): single use, 30 minutes, newest link only.
 * Every session of the account ends (whoever had the old password is logged out) and any log-in
 * lockout ends; the user then logs in with the new password.
 */
@Injectable()
export class ResetPasswordUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(EMAIL_LINK_REPOSITORY) private readonly links: EmailLinkRepository,
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(PASSWORD_HASHER) private readonly passwords: PasswordHasher,
    @Inject(ADMIN_AUDIT_LOG) private readonly audit: AdminAuditLog,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ token, password }: ResetPasswordRequest): Promise<void> {
    const { link, newestId } = await linkFor(this.links, token, 'reset_password');
    const user = await this.accounts.findById(link.props().userId);
    if (!user?.isActive) throw new UnauthorizedError('EMAIL_LINK_EXPIRED', 'Ask for a new link');
    // A link sent to an email the account has since replaced no longer works.
    const { email, emailConfirmedAt } = user.props();
    if (!emailConfirmedAt || link.props().email !== email) throw new UnauthorizedError('EMAIL_LINK_EXPIRED', 'Ask for a new link');
    link.use(this.clock.now(), newestId);
    user.resetPassword(await this.passwords.hash(password));
    await this.links.useWith(user, link);
    await this.sessions.endAllForUser(user.id, 'password_reset', this.clock.now());
    if (user.props().kind === 'admin') await this.audit.record({ adminId: user.id, action: 'admin.password_reset', at: this.clock.now() });
  }
}
