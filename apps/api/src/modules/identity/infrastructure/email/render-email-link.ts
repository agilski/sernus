import type { EmailChangeNoticeMessage, EmailLinkMessage } from '../../application/ports/email-sender.port.js';
import { EMAIL_CHANGE_NOTICE_MESSAGES, EMAIL_LINK_MESSAGES } from './messages.js';

const PATHS = { confirm_email: 'confirm-email', reset_password: 'reset-password' } as const;

/**
 * Subject, plain text and link of an account email, in the user's language (English fallback).
 * The token goes after `#`: browsers never send that part to a server, so it stays out of web and
 * proxy logs, and link scanners can't use it up (the page posts it to the API).
 */
export const renderEmailLink = (message: EmailLinkMessage, webAppUrl: string): { subject: string; text: string; link: string } => {
  const copy = (EMAIL_LINK_MESSAGES[message.locale] ?? EMAIL_LINK_MESSAGES.en!)[message.purpose];
  const app = { customer: '', staff: '/provider', admin: '/admin' }[message.kind];
  const link = `${webAppUrl.replace(/\/+$/, '')}${app}/${PATHS[message.purpose]}#token=${encodeURIComponent(message.token)}`;
  const text = [copy.greeting(message.name), '', copy.body, '', `${copy.action}: ${link}`, '', copy.validFor, copy.ignore].join('\n');
  return { subject: copy.subject, text, link };
};

/** Subject and plain text of the notice to an old email (no link: nothing to click). */
export const renderEmailChangeNotice = (message: EmailChangeNoticeMessage): { subject: string; text: string } => {
  const copy = EMAIL_CHANGE_NOTICE_MESSAGES[message.locale] ?? EMAIL_CHANGE_NOTICE_MESSAGES.en!;
  return { subject: copy.subject, text: [copy.greeting(message.name), '', copy.body, '', copy.help].join('\n') };
};
