import { Injectable, Logger } from '@nestjs/common';
import type { EmailChangeNoticeMessage, EmailLinkMessage, EmailSender } from '../../application/ports/email-sender.port.js';
import { renderEmailChangeNotice, renderEmailLink } from './render-email-link.js';

/**
 * Stand-in until an email provider is chosen (decisions.md → Open decisions): renders the email,
 * sends nothing and logs ids only, never the address, link or token.
 */
@Injectable()
export class LoggingEmailSender implements EmailSender {
  readonly #logger = new Logger('EmailSender');

  constructor(private readonly webAppUrl: string) {}

  async send(message: EmailLinkMessage): Promise<void> {
    renderEmailLink(message, this.webAppUrl);
    this.#logger.log({ event: 'email.not_sent', template: message.purpose, userId: message.userId, locale: message.locale });
  }

  async sendNotice(message: EmailChangeNoticeMessage): Promise<void> {
    renderEmailChangeNotice(message);
    this.#logger.log({ event: 'email.not_sent', template: 'email_change_notice', userId: message.userId, locale: message.locale });
  }
}
