import type { ProviderCard } from '@sernus/contracts';

/**
 * The label on a provider card's photo (product.md → Card label). The dot follows `tone`: open
 * green, soon amber, closed grey, quote Very Peri.
 */
export type CardLabel =
  | { kind: 'quoteOnly'; tone: 'quote' }
  | { kind: 'today' | 'tomorrow'; tone: 'open' }
  | { kind: 'next'; tone: 'soon'; date: string }
  | { kind: 'full' | 'noSlots'; tone: 'closed' }
  | { kind: 'lastSlot'; tone: 'soon' }
  | { kind: 'slots'; tone: 'open'; count: number }
  | { kind: 'from'; tone: 'open'; time: string };

/** Up to this many free slots show as a count ("3 slots"); more show the first time ("From 10:30"). */
const FEW_SLOTS = 3;

/** The calendar date (YYYY-MM-DD) of an instant on a clock. */
const dayOn = (at: Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * With no When picked the label looks at the next 7 days, on the provider's own clock; with one it
 * counts the free slots in the picked window (owner decided 2026-12-26: 1 slot left, 2–3 slots, else From 10:30).
 */
export function cardLabel(card: Pick<ProviderCard, 'serviceTypes' | 'timeZone' | 'nextFreeSlot' | 'freeInWindow'>, whenPicked: boolean, now: Date): CardLabel {
  if (!card.serviceTypes.includes('standard')) return { kind: 'quoteOnly', tone: 'quote' };
  if (whenPicked) {
    const window = card.freeInWindow ?? { count: 0, first: null };
    if (window.count === 0 || !window.first) return { kind: 'noSlots', tone: 'closed' };
    if (window.count === 1) return { kind: 'lastSlot', tone: 'soon' };
    if (window.count <= FEW_SLOTS) return { kind: 'slots', tone: 'open', count: window.count };
    return { kind: 'from', tone: 'open', time: window.first };
  }
  if (!card.nextFreeSlot) return { kind: 'full', tone: 'closed' };
  const today = dayOn(now, card.timeZone);
  const slotDay = dayOn(new Date(card.nextFreeSlot), card.timeZone);
  if (slotDay === today) return { kind: 'today', tone: 'open' };
  if (slotDay === nextDay(today)) return { kind: 'tomorrow', tone: 'open' };
  return { kind: 'next', tone: 'soon', date: slotDay };
}
