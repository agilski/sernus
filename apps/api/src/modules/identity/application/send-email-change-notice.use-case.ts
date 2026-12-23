import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { EMAIL_CHANGE_NOTICE_REPOSITORY, type EmailChangeNoticeRepository } from './ports/email-change-notice.repository.js';
import { EMAIL_SENDER, type EmailSender } from './ports/email-sender.port.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/**
 * Worker side of `EmailChangedBySupport` (13.3): tells the old confirmed address that Sernus moved
 * the email, then forgets that address. Safe to run twice: a sent notice is skipped.
 */
@Injectable()
export class SendEmailChangeNoticeUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(EMAIL_CHANGE_NOTICE_REPOSITORY) private readonly notices: EmailChangeNoticeRepository,
    @Inject(EMAIL_SENDER) private readonly sender: EmailSender,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(noticeId: string): Promise<'sent' | 'skipped'> {
    const notice = await this.notices.find(noticeId);
    if (!notice?.oldEmail || notice.sentAt) return 'skipped';
    const user = await this.accounts.findById(notice.userId);
    if (!user) return 'skipped';
    const { name, locale, kind } = user.props();
    await this.sender.sendNotice({ userId: user.id, to: notice.oldEmail, name, locale, kind });
    await this.notices.markSent(noticeId, this.clock.now());
    return 'sent';
  }
}
