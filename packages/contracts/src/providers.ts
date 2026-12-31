import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';
import { CategorySuggestionDeclineReason } from './catalog.js';
import { ProviderMemberRole, ProviderOrgStatus } from './roles.js';

/** product.md → Provider onboarding: the setup checklist, in order (as in Figma P07). Steps 1 to 5 are required to submit. */
export const SetupStepKey = z.enum([
  'business_basics',
  'location',
  'services',
  'payment',
  'owner_id',
  'photos',
  'working_hours',
  'online_links',
  'team',
]);
export type SetupStepKey = z.infer<typeof SetupStepKey>;

export const SETUP_STEPS: readonly { key: SetupStepKey; required: boolean }[] = SetupStepKey.options.map((key, i) => ({ key, required: i < 5 }));

export const SetupStep = z.object({ key: SetupStepKey, required: z.boolean(), done: z.boolean() });
export type SetupStep = z.infer<typeof SetupStep>;

// ─── Sernus review (roadmap 3.5) ──────────────────────────────────────────────

/** Why Sernus turned a business down (S01 Reject): clear abuse only. */
export const RejectionReason = z.enum(['fake_business', 'service_not_allowed', 'id_mismatch', 'other']);
export type RejectionReason = z.infer<typeof RejectionReason>;

/** A setup step Sernus asks the Owner to fix, with what to change. */
export const FlaggedStep = z.object({ step: SetupStepKey, note: z.string().trim().min(1).max(500) });
export type FlaggedStep = z.infer<typeof FlaggedStep>;

/** Sernus's latest decision the Owner has to act on (asked for changes, or rejected), for Getting started. */
export const ReviewFeedback = z.object({
  decision: z.enum(['changes_requested', 'rejected']),
  /** Rejected only. */
  reason: RejectionReason.nullable(),
  /** The note to the Owner. */
  note: z.string().nullable(),
  /** Asked for changes only: the flagged steps and their notes. */
  steps: z.array(FlaggedStep),
  at: UtcTimestamp,
});
export type ReviewFeedback = z.infer<typeof ReviewFeedback>;

/** Worked out from the business's data each time (a step done can become undone). */
export const SetupChecklist = z.object({
  steps: z.array(SetupStep).length(9),
  /** Required steps not done yet. */
  requiredLeft: z.number().int().min(0).max(5),
  /** Every required step is done and the business is a draft (or Sernus asked for changes). */
  canSubmit: z.boolean(),
  /** While changes are requested or after a rejection: what Sernus said. */
  review: ReviewFeedback.nullable(),
});
export type SetupChecklist = z.infer<typeof SetupChecklist>;

/** The caller's business, as the provider app shows it in the header and on Getting started. */
export const ProviderBusiness = z.object({
  id: Id,
  /** Set in step 1; null on a new draft. */
  name: z.string().nullable(),
  status: ProviderOrgStatus,
  categoryId: Id.nullable(),
  /** The caller's role there. */
  role: ProviderMemberRole,
  /**
   * Suspended by Sernus (13.3): the banner (red on Bookings for the Owner and Admins, short on My jobs for
   * Operators). `reason` is null for Operators. Null when not suspended.
   */
  suspension: z.object({ reason: z.string().nullable(), at: UtcTimestamp }).nullable(),
});
export type ProviderBusiness = z.infer<typeof ProviderBusiness>;

// ─── Setup steps (roadmap 3.3) ────────────────────────────────────────────────

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);

/** Specialties on the profile (owner decided 2027-02-13): the provider's own tags. */
export const MAX_SPECIALTIES = 6;
export const SPECIALTY_MAX = 30;
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null));
const uniqueIds = (ids: readonly string[]) => new Set(ids).size === ids.length;

/** Step 1. Picking the `other` category needs a suggestion (Sernus checks it); otherwise it is dropped. */
export const BusinessBasicsRequest = z.object({
  name: trimmed(2, 80),
  details: optionalText(500),
  yearsExperience: z.number().int().min(0).max(99).nullish().transform((value) => value ?? null),
  categoryId: Id,
  suggestedCategory: optionalText(60),
  /** The provider's own tags for the profile's Specialties chips ("AC servicing", "Install"); none hides them. */
  specialties: z
    .array(trimmed(1, SPECIALTY_MAX))
    .max(MAX_SPECIALTIES)
    .refine((tags) => new Set(tags.map((t) => t.toLocaleLowerCase())).size === tags.length, 'Each specialty once')
    .default([]),
});
export type BusinessBasicsRequest = z.infer<typeof BusinessBasicsRequest>;

/** Roughly Indonesia, to catch a swapped latitude and longitude or a point picked by mistake. */
const INDONESIA = { minLat: -11.5, maxLat: 6.5, minLng: 94.5, maxLng: 141.5 };

/** Step 2: the base picked on the map, and the live catalog areas (cities) served. */
export const LocationRequest = z.object({
  address: trimmed(5, 300),
  lat: z.number().min(INDONESIA.minLat).max(INDONESIA.maxLat),
  lng: z.number().min(INDONESIA.minLng).max(INDONESIA.maxLng),
  areaIds: z.array(Id).min(1).max(20).refine(uniqueIds, 'Each area once'),
});
export type LocationRequest = z.infer<typeof LocationRequest>;

/** Banks customers transfer to (codes; the apps show the names in BANK_NAMES). */
export const BANKS = [
  'bca',
  'mandiri',
  'bri',
  'bni',
  'bsi',
  'btn',
  'cimb_niaga',
  'permata',
  'danamon',
  'ocbc',
  'panin',
  'maybank',
  'mega',
  'sinarmas',
  'btpn_jenius',
  'jago',
  'seabank',
  'blu',
] as const;
export const Bank = z.enum(BANKS);
export type Bank = z.infer<typeof Bank>;

/** Bank names are proper nouns: the same in every language. */
export const BANK_NAMES: Record<Bank, string> = {
  bca: 'BCA',
  mandiri: 'Mandiri',
  bri: 'BRI',
  bni: 'BNI',
  bsi: 'BSI',
  btn: 'BTN',
  cimb_niaga: 'CIMB Niaga',
  permata: 'Permata',
  danamon: 'Danamon',
  ocbc: 'OCBC',
  panin: 'Panin',
  maybank: 'Maybank',
  mega: 'Bank Mega',
  sinarmas: 'Bank Sinarmas',
  btpn_jenius: 'Jenius (BTPN)',
  jago: 'Bank Jago',
  seabank: 'SeaBank',
  blu: 'blu by BCA Digital',
};

/** At most this many bank accounts per provider (one main, the rest backups). */
export const MAX_BANK_ACCOUNTS = 5;

/** Step 4. The first bank account becomes the main account customers pay into. */
export const AddBankAccountRequest = z.object({
  bank: Bank,
  accountNumber: z.string().regex(/^\d{10,16}$/),
  /** Customers see it to check who they pay; Sernus checks it matches the Owner. */
  accountHolder: trimmed(2, 100),
});
export type AddBankAccountRequest = z.infer<typeof AddBankAccountRequest>;

/** Step 4: the QRIS image (an uploaded `qris_code`); one per provider, a new one replaces it. */
export const SetQrisRequest = z.object({ mediaId: Id });
export type SetQrisRequest = z.infer<typeof SetQrisRequest>;

/**
 * Sernus's check of a payment method (13.3): what a live business adds waits (`pending`, never shown
 * to customers) until Sernus approves it; what was there at approval is `approved`. A rejected one is removed.
 */
export const PaymentMethodReview = z.enum(['approved', 'pending']);
export type PaymentMethodReview = z.infer<typeof PaymentMethodReview>;

export const ProviderPaymentMethod = z.discriminatedUnion('kind', [
  z.object({ id: Id, kind: z.literal('bank'), bank: Bank, accountNumber: z.string(), accountHolder: z.string(), isMain: z.boolean(), review: PaymentMethodReview }),
  z.object({ id: Id, kind: z.literal('qris'), mediaId: Id, review: PaymentMethodReview }),
]);
export type ProviderPaymentMethod = z.infer<typeof ProviderPaymentMethod>;

/** Why Sernus turned down a new payment method (13.3). */
export const PaymentMethodRejectReason = z.enum(['name_mismatch', 'wrong_details', 'qris_unreadable', 'other']);
export type PaymentMethodRejectReason = z.infer<typeof PaymentMethodRejectReason>;
export const PAYMENT_REJECT_NOTE_MAX = 500;
/** How long a rejection stays in Payment methods → Recently rejected. */
export const PAYMENT_REJECTION_KEEP_DAYS = 30;

/** Payment methods → Recently rejected: the method is gone; this is what Sernus said, kept 30 days. */
export const RejectedPaymentMethod = z.strictObject({
  id: Id,
  kind: z.enum(['bank', 'qris']),
  bank: Bank.nullable(),
  accountNumberLast4: z.string().nullable(),
  reason: PaymentMethodRejectReason,
  /** Sernus's note, shown only here (never in a notification). */
  note: z.string().nullable(),
  at: UtcTimestamp,
});
export type RejectedPaymentMethod = z.infer<typeof RejectedPaymentMethod>;

/** Step 5: the Owner's KTP photo (an uploaded `ktp`). Only Sernus sees it; deleted 30 days after approval. */
export const SetOwnerIdRequest = z.object({ mediaId: Id });
export type SetOwnerIdRequest = z.infer<typeof SetOwnerIdRequest>;

export const OwnerIdView = z.object({ uploaded: z.boolean(), uploadedAt: UtcTimestamp.nullable() });
export type OwnerIdView = z.infer<typeof OwnerIdView>;

export const MAX_GALLERY_PHOTOS = 24;

/**
 * Step 6: every photo at once (uploaded `provider_photo`s); photos left out are deleted. There is no
 * cover photo (owner decided 2027-02-13): the first gallery photo leads the profile and the search card.
 */
export const PhotosRequest = z
  .object({
    profileMediaId: Id.nullable(),
    /** In display order: the first leads the profile's carousel and the search card. */
    galleryMediaIds: z.array(Id).max(MAX_GALLERY_PHOTOS),
  })
  .refine((p) => uniqueIds([p.profileMediaId, ...p.galleryMediaIds].filter((v): v is string => v !== null)), 'Each photo once');
export type PhotosRequest = z.infer<typeof PhotosRequest>;

/** Wall-clock time in the provider's time zone, on the hour or half hour. */
export const TimeOfDay = z.string().regex(/^([01]\d|2[0-3]):(00|30)$/);
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** 1 = Monday … 7 = Sunday (ISO). */
export const Weekday = z.number().int().min(1).max(7);

export const OpenDay = z
  .object({ weekday: Weekday, opens: TimeOfDay, closes: TimeOfDay })
  .refine((d) => minutes(d.opens) < minutes(d.closes), 'Opens before it closes');
export type OpenDay = z.infer<typeof OpenDay>;

/** Step 7: the open days; days left out are off. New businesses start Mon–Sat 08:00–17:00. */
export const WorkingHoursRequest = z.object({
  days: z
    .array(OpenDay)
    .min(1)
    .max(7)
    .refine((days) => new Set(days.map((d) => d.weekday)).size === days.length, 'Each weekday once'),
});
export type WorkingHoursRequest = z.infer<typeof WorkingHoursRequest>;

/** A calendar date in the provider's time zone. */
export const LocalDate = z.iso.date();

/** A business-wide closed date (a public holiday); customers see "Closed" and the reason. */
export const AddClosedDateRequest = z.object({ date: LocalDate, reason: optionalText(100) });
export type AddClosedDateRequest = z.infer<typeof AddClosedDateRequest>;

export const ClosedDate = z.object({ date: LocalDate, reason: z.string().nullable() });
export type ClosedDate = z.infer<typeof ClosedDate>;

/**
 * Host and path of an https URL, without the URL class: React Native's URL can't read them, and
 * these schemas run in the apps too.
 */
const partsOf = (url: string) => {
  const match = /^https:\/\/([^/?#:@]+)(?=[:/?#]|$)(?::\d+)?([^?#]*)/i.exec(url);
  return match ? { host: match[1]!.toLowerCase(), path: match[2] || '/' } : null;
};

const httpsUrl = z.url({ protocol: /^https$/ }).max(300);
const link = <T extends z.ZodType<string>>(value: T) =>
  z
    .object({ value, on: z.boolean() })
    .nullish()
    .transform((v) => v ?? null);

const facebookUrl = z
  .string()
  .trim()
  .max(300)
  .transform((raw) => (/^https?:\/\//i.test(raw) ? raw.replace(/^http:/i, 'https:') : `https://${raw}`))
  .transform((url) => url.replace(/^https:\/\/(m\.|web\.)?facebook\.com/i, 'https://www.facebook.com'))
  .refine((url) => ['www.facebook.com', 'fb.com'].includes(partsOf(url)?.host ?? ''), 'A facebook.com link');

const GOOGLE_MAPS_HOSTS = ['maps.app.goo.gl', 'goo.gl', 'www.google.com', 'google.com', 'maps.google.com'];
const googleMapsUrl = httpsUrl.refine((url) => {
  const parts = partsOf(url);
  if (!parts || !GOOGLE_MAPS_HOSTS.includes(parts.host)) return false;
  return parts.host === 'maps.app.goo.gl' || parts.host === 'maps.google.com' || parts.path.startsWith('/maps');
}, 'A Google Maps link');

/** Step 8: each link with whether it shows on the profile. */
export const OnlineLinksRequest = z.object({
  website: link(httpsUrl),
  instagram: link(
    z
      .string()
      .trim()
      .regex(/^@?[A-Za-z0-9._]{1,30}$/)
      .transform((handle) => handle.replace(/^@/, '')),
  ),
  facebook: link(facebookUrl),
  googleMaps: link(googleMapsUrl),
});
export type OnlineLinksRequest = z.infer<typeof OnlineLinksRequest>;

const LinkView = z.object({ value: z.string(), on: z.boolean() }).nullable();

/** Everything the setup steps (and later Settings) edit, for the provider team. */
export const ProviderProfile = z.object({
  id: Id,
  status: ProviderOrgStatus,
  name: z.string().nullable(),
  details: z.string().nullable(),
  yearsExperience: z.number().int().nullable(),
  categoryId: Id.nullable(),
  suggestedCategory: z.string().nullable(),
  /** Sernus didn't add the last suggestion (13.3): the business is still in Other; cleared by a new one. */
  suggestionDeclined: z.object({ reason: CategorySuggestionDeclineReason, at: UtcTimestamp }).nullable(),
  /** Locked once Sernus approves the business. */
  categoryLocked: z.boolean(),
  location: z.object({ address: z.string(), lat: z.number(), lng: z.number() }).nullable(),
  areaIds: z.array(Id),
  photos: z.object({ profileMediaId: Id.nullable(), galleryMediaIds: z.array(Id) }),
  specialties: z.array(z.string()),
  workingHours: z.array(OpenDay),
  /** The pre-set hours were saved (looked at) at least once. */
  workingHoursSaved: z.boolean(),
  /** Today and later. */
  closedDates: z.array(ClosedDate),
  links: z.object({ website: LinkView, instagram: LinkView, facebook: LinkView, googleMaps: LinkView }),
  /** IANA zone the hours and dates are in. */
  timeZone: z.string(),
});
export type ProviderProfile = z.infer<typeof ProviderProfile>;

/** `error.code` values from the business routes. */
export const ProviderErrorCode = z.enum([
  /** The staff account is already in a team (one team at a time): it can't start a business. */
  'ALREADY_IN_TEAM',
  /** In review (or rejected): nothing can change until Sernus decides (or support reopens it). */
  'BUSINESS_LOCKED',
  /** The category can't change once Sernus approved the business. */
  'CATEGORY_LOCKED',
  /** No such category. */
  'CATEGORY_UNKNOWN',
  /** `other` was picked without saying which category. */
  'CATEGORY_SUGGESTION_REQUIRED',
  /** An area that doesn't exist, is hidden or isn't live yet. */
  'AREA_NOT_AVAILABLE',
  /** This bank account is already added. */
  'BANK_ACCOUNT_EXISTS',
  'TOO_MANY_BANK_ACCOUNTS',
  /** Make another bank account the main one first. */
  'MAIN_ACCOUNT_REMOVAL',
  /** A live business keeps at least one payment method. */
  'LAST_PAYMENT_METHOD',
  /** The KTP is only taken before approval. */
  'OWNER_ID_LOCKED',
  'CLOSED_DATE_IN_PAST',
  'CLOSED_DATE_TOO_FAR',
  /** Submit for review: a required step (1 to 5) isn't done. */
  'SETUP_INCOMPLETE',
  /** Submit for review: only a draft, or a business Sernus asked to change, can be submitted. */
  'SUBMIT_NOT_ALLOWED',
  /** A Sernus decision on a business that isn't waiting for review. */
  'NOT_IN_REVIEW',
  /** Support reopens only a rejected business. */
  'NOT_REJECTED',
]);
export type ProviderErrorCode = z.infer<typeof ProviderErrorCode>;
