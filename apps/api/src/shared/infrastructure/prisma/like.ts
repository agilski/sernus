/**
 * The text with `LIKE`'s wildcards escaped (Postgres's default escape character, `\`), so `%`, `_`
 * and `\` typed by a user match only themselves. Prisma's `contains` doesn't do this.
 */
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** `ILIKE` pattern for "contains the text". */
export const containsPattern = (text: string) => `%${escapeLike(text)}%`;
