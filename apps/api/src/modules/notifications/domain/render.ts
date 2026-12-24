import type { Locale, ProviderMemberRole, ReviewFlagReason, CustomerSanctionReason, PaymentMethodRejectReason, CategorySuggestionDeclineReason } from '@sernus/contracts';
import { formatRupiah } from '@sernus/ui-tokens';
import { en } from './messages/en.js';
import type { Facts, NotificationType } from './notification-rules.js';

/** The facts as words: names with fallbacks, money and times formatted, all strings. */
export type Words = Record<string, string>;
export interface Rendered {
  title: string;
  body: string;
}

/** One language's notification copy. Adding a language = one more catalog in `CATALOGS`. */
export interface Catalog {
  /** The Intl locale for dates (e.g. en-GB: "Sat 21 Nov, 10:00"). */
  intlLocale: string;
  words: {
    aCustomer: string;
    theProvider: string;
    yourTechnician: string;
    someone: string;
    /** Days off: "Sun 20 Dec to Tue 22 Dec (3 days)". */
    range: (first: string, last: string, n: number) => string;
    roles: Record<ProviderMemberRole, string>;
    /** A review flag's reason, as it reads after a colon (13.3). */
    flagReasons: Record<ReviewFlagReason, string>;
    /** Why Sernus warned or banned a customer, as it reads after "about" or "for" (13.3). */
    sanctionReasons: Record<CustomerSanctionReason, string>;
    /** A payment method's kind, as it reads after "your new" (13.3). */
    methodKinds: Record<'bank' | 'qris', string>;
    /** Why Sernus turned down a payment method, as it reads after a colon (13.3). */
    paymentRejectReasons: Record<PaymentMethodRejectReason, string>;
    /** Why Sernus didn't add a category suggestion, as it reads after a colon (13.3). */
    suggestionDeclineReasons: Record<CategorySuggestionDeclineReason, string>;
  };
  types: Record<NotificationType, (w: Words) => Rendered>;
}

const CATALOGS: Partial<Record<Locale, Catalog>> = { en };

const str = (v: Facts[string] | undefined): string | null => (v === null || v === undefined ? null : Array.isArray(v) ? v.join(',') : String(v));

/** A local date (YYYY-MM-DD) as "Sun 20 Dec". */
const day = (c: Catalog, date: string) => new Intl.DateTimeFormat(c.intlLocale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** A statement month (YYYY-MM) as "December 2026". */
const month = (c: Catalog, ym: string) => new Intl.DateTimeFormat(c.intlLocale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-01T00:00:00Z`));

/** An instant on the business's clock: "Sat 21 Nov, 10:00", or the date alone for a full-day job. */
const when = (c: Catalog, iso: string, timeZone: string, allDay: boolean) =>
  new Intl.DateTimeFormat(c.intlLocale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone,
    ...(allDay ? {} : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' as const }),
  }).format(new Date(iso));

const dates = (c: Catalog, list: readonly string[]) => {
  const sorted = [...list].sort();
  if (sorted.length === 0) return '';
  if (sorted.length === 1) return day(c, sorted[0]!);
  return c.words.range(day(c, sorted[0]!), day(c, sorted.at(-1)!), sorted.length);
};

/** Words the stored facts in `locale` (English until another catalog ships). */
export function render(type: NotificationType, facts: Facts, locale: Locale): Rendered {
  const c = CATALOGS[locale] ?? en;
  const w: Words = {};
  for (const [k, v] of Object.entries(facts)) w[k] = str(v) ?? '';
  w.business = str(facts.business) ?? c.words.theProvider;
  w.customer = str(facts.customer) ?? c.words.aCustomer;
  w.operator = str(facts.operator) ?? c.words.yourTechnician;
  w.name = str(facts.name) ?? c.words.someone;
  w.from = str(facts.from) ?? '';
  if (typeof facts.amount === 'number') w.amount = formatRupiah(facts.amount);
  if (typeof facts.when === 'string' && typeof facts.timeZone === 'string') w.when = when(c, facts.when, facts.timeZone, facts.allDay === true);
  if (typeof facts.until === 'string' && typeof facts.timeZone === 'string') w.until = when(c, facts.until, facts.timeZone, false);
  if (typeof facts.day === 'string') w.day = day(c, facts.day);
  if (typeof facts.month === 'string' && /^\d{4}-\d{2}$/.test(facts.month)) w.month = month(c, facts.month);
  if (Array.isArray(facts.dates)) w.dates = dates(c, facts.dates as readonly string[]);
  if (typeof facts.role === 'string' && facts.role in c.words.roles) w.role = c.words.roles[facts.role as ProviderMemberRole];
  if (typeof facts.flagReason === 'string' && facts.flagReason in c.words.flagReasons) w.flagReason = c.words.flagReasons[facts.flagReason as ReviewFlagReason];
  if (typeof facts.sanctionReason === 'string' && facts.sanctionReason in c.words.sanctionReasons) {
    w.sanctionReason = c.words.sanctionReasons[facts.sanctionReason as CustomerSanctionReason];
  }
  if (facts.methodKind === 'bank' || facts.methodKind === 'qris') w.methodKind = c.words.methodKinds[facts.methodKind];
  if (typeof facts.paymentRejectReason === 'string' && facts.paymentRejectReason in c.words.paymentRejectReasons) {
    w.paymentRejectReason = c.words.paymentRejectReasons[facts.paymentRejectReason as PaymentMethodRejectReason];
  }
  if (typeof facts.suggestionDeclineReason === 'string' && facts.suggestionDeclineReason in c.words.suggestionDeclineReasons) {
    w.suggestionDeclineReason = c.words.suggestionDeclineReasons[facts.suggestionDeclineReason as CategorySuggestionDeclineReason];
  }
  return c.types[type](w);
}
