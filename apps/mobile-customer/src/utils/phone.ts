import { normalizeIndonesianPhone } from '@sernus/contracts';

/**
 * The phone field sits after a fixed `+62` box, so `812…` means `+62812…`; a number typed with its own
 * `0`, `62` or `+62` start is kept. Returns E.164 (`+6281298765432`) or null if it isn't an Indonesian mobile.
 */
export function phoneFromField(typed: string): string | null {
  const compact = typed.replace(/[\s\-.()]/g, '');
  if (!compact) return null;
  const withStart = /^(\+?62|0)/.test(compact) ? compact : `+62${compact}`;
  return normalizeIndonesianPhone(withStart);
}

/** `+6281298765432` → `+62 812 9876 5432`. */
export function formatPhone(e164: string): string {
  const local = e164.replace(/^\+62/, '');
  return ['+62', local.slice(0, 3), local.slice(3, 7), local.slice(7)].filter(Boolean).join(' ');
}
