/**
 * Review chips (design.md → Review chips, 23 Dec 2026): chips under the stars follow the rating, 4–5
 * "What went well?", 1–3 "What could be better?". A chip adds a set sentence to the comment and shows
 * ticked only while that exact sentence is in it; tapping a ticked chip takes the sentence out. The
 * posted review is just stars and the comment. "AC is cold again" is for AC only (owner decided 2027-02-16).
 */
export type GoodChip = 'onTime' | 'tidy' | 'friendly' | 'explained' | 'fairPrice' | 'acCold';
export type BadChip = 'late' | 'messy' | 'noExplain' | 'priceUp' | 'notFixed';
export type ReviewChip = GoodChip | BadChip;

const GOOD: readonly GoodChip[] = ['onTime', 'tidy', 'friendly', 'explained', 'fairPrice'];
const BAD: readonly BadChip[] = ['late', 'messy', 'noExplain', 'priceUp', 'notFixed'];

/** The chips for a rating (0 = not rated yet) and the provider's category slug. */
export function chipsFor(rating: number, categorySlug: string | null): { kind: 'good' | 'bad' | null; chips: ReviewChip[] } {
  if (rating < 1) return { kind: null, chips: [] };
  if (rating >= 4) return { kind: 'good', chips: categorySlug === 'ac' ? [...GOOD, 'acCold'] : [...GOOD] };
  return { kind: 'bad', chips: [...BAD] };
}

export const hasSentence = (comment: string, sentence: string): boolean => comment.includes(sentence);

/** Adds the sentence at the end (one space after the text), or takes it out when it is there. */
export function toggleSentence(comment: string, sentence: string): string {
  if (hasSentence(comment, sentence)) {
    const i = comment.indexOf(sentence);
    const before = comment.slice(0, i).replace(/\s+$/, '');
    const after = comment.slice(i + sentence.length).replace(/^\s+/, '');
    return before && after ? `${before} ${after}` : before || after;
  }
  if (!comment) return sentence;
  return /\s$/.test(comment) ? `${comment}${sentence}` : `${comment} ${sentence}`;
}
