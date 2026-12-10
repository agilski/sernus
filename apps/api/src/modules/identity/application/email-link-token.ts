import { UnauthorizedError } from '../../../shared/domain/index.js';
import type { EmailLink, EmailLinkPurpose } from '../domain/email-link.js';
import type { EmailLinkRepository } from './ports/email-link.repository.js';
import { hashSecretToken } from './secret-token.js';

/** The link a token opens, with the id of the newest link of its purpose; EMAIL_LINK_EXPIRED when unknown. */
export const linkFor = async (
  links: EmailLinkRepository,
  token: string,
  purpose: EmailLinkPurpose,
): Promise<{ link: EmailLink; newestId: string }> => {
  const link = await links.findByTokenHash(hashSecretToken(token));
  const { userId, purpose: linkPurpose } = link?.props() ?? {};
  const newest = link && linkPurpose === purpose ? await links.newest(userId!, purpose) : null;
  if (!link || !newest) throw new UnauthorizedError('EMAIL_LINK_EXPIRED', 'Ask for a new link');
  return { link, newestId: newest.id };
};
