/**
 * The avatar's letters: first letter of the first and last name (`Tara Anindya` → `TA`). Words with no
 * letter or digit are skipped, and a word's leading punctuation too (`Angin Segar AC (Demo)` → `AD`).
 */
export function initialsOf(name: string): string {
  const firsts = name
    .trim()
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/u)?.[0])
    .filter((c): c is string => c !== undefined);
  if (firsts.length === 0) return '';
  const last = firsts.length > 1 ? firsts[firsts.length - 1]! : '';
  return (firsts[0]! + last).toUpperCase();
}
