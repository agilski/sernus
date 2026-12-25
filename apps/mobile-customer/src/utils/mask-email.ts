/**
 * The email as Check your email shows it (`t••••••••••a@gmail.com`): first and last letter of the
 * name, one dot per hidden letter, the domain in full, so the customer can spot a typo.
 */
export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const at = trimmed.lastIndexOf('@');
  const name = trimmed.slice(0, at);
  const domain = trimmed.slice(at);
  if (name.length <= 1) return `•${domain}`;
  if (name.length === 2) return `${name[0]}•${domain}`;
  return `${name[0]}${'•'.repeat(name.length - 2)}${name[name.length - 1]}${domain}`;
}
