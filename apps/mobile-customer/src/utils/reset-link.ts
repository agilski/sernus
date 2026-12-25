import { EmailLinkToken } from '@sernus/contracts';

/**
 * The token of a password reset link (`…/reset-password#token=…`, from the web domain through
 * Android App Links or the `sernus://` scheme). Only the part after `#`, which never reaches a
 * server; anything else gives null. Keep the result in memory only.
 */
export function resetTokenFrom(url: string | null): string | null {
  if (!url) return null;
  const hash = url.indexOf('#');
  const path = (hash < 0 ? url : url.slice(0, hash)).split('?')[0]!;
  if (hash < 0 || !/(^|\/)reset-password\/?$/.test(path)) return null;
  const raw = new URLSearchParams(url.slice(hash + 1)).get('token');
  if (!raw) return null;
  const parsed = EmailLinkToken.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
