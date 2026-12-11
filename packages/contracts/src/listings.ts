import { z } from 'zod';
import { Id, Rupiah, UtcTimestamp } from './common.js';

/** A service a provider offers (roadmap 3.4). Paused ones are hidden from customers; their bookings go ahead. */
export const ListingStatus = z.enum(['active', 'paused']);
export type ListingStatus = z.infer<typeof ListingStatus>;

/** How long one booking takes: whole hours (blocks the slots) or the whole day. */
export const ListingDuration = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('hours'), hours: z.number().int().min(1).max(12) }),
  z.object({ kind: z.literal('full_day') }),
]);
export type ListingDuration = z.infer<typeof ListingDuration>;

/** Most units a customer can pick on one booking; 1 means no quantity stepper. */
export const MAX_LISTING_QUANTITY = 50;
/** Services per provider, paused ones included. */
export const MAX_LISTINGS = 50;

const title = z.string().trim().min(2).max(80);
const description = z
  .string()
  .trim()
  .max(300)
  .nullish()
  .transform((value) => (value ? value : null));
/** A price customers see: whole Rupiah, Rp 1 up to Rp 1 billion (prices are 32-bit integers). */
export const MAX_LISTING_PRICE = 1_000_000_000;
const price = Rupiah.min(1).max(MAX_LISTING_PRICE);

/** Book Now: a fixed price per unit, booked into an hourly slot. */
export const StandardListing = z.object({
  serviceType: z.literal('standard'),
  title,
  description,
  /** Per unit when the customer picks a quantity. */
  price,
  duration: ListingDuration,
  maxQuantity: z.number().int().min(1).max(MAX_LISTING_QUANTITY),
});

/** What each quote for this service starts with (the provider can change both per quote). */
export const ListingDeposit = z.object({
  percent: z.number().int().min(10).max(50),
  refundTerms: z.string().trim().min(10).max(1000),
});
export type ListingDeposit = z.infer<typeof ListingDeposit>;

/** Request a Quote: priced after a brief; can span several days. */
export const QuoteListing = z.object({
  serviceType: z.literal('quote'),
  title,
  description,
  /** Shown as "From Rp …"; null shows "Custom". */
  priceFrom: price.nullable(),
  /** Customers can't ask for a start date sooner than this. */
  minimumNoticeDays: z.number().int().min(0).max(90),
  duration: ListingDuration,
  deposit: ListingDeposit.nullable(),
});

/** Add or edit a service; the type can't change once it exists. */
export const ListingRequest = z.discriminatedUnion('serviceType', [StandardListing, QuoteListing]);
export type ListingRequest = z.infer<typeof ListingRequest>;

/**
 * What responses add. `description` is plain here: the request's transform (empty → null) can't be
 * described in the API docs, and the server always sends the normalised value.
 */
const meta = { id: Id, status: ListingStatus, updatedAt: UtcTimestamp, description: z.string().nullable() };

/** A service as its provider's team sees it. */
export const ProviderListing = z.discriminatedUnion('serviceType', [StandardListing.extend(meta), QuoteListing.extend(meta)]);
export type ProviderListing = z.infer<typeof ProviderListing>;

/** `error.code` values from the service routes. */
export const ListingErrorCode = z.enum([
  /** Pick the business's category (setup step 1) before adding services. */
  'LISTING_NEEDS_CATEGORY',
  /** The category doesn't offer this service type. */
  'SERVICE_TYPE_NOT_ALLOWED',
  /** A standard service can't become a quote service, or the other way round. */
  'SERVICE_TYPE_LOCKED',
  'TOO_MANY_LISTINGS',
  /** A business keeps at least one service (add another first). */
  'LAST_LISTING',
]);
export type ListingErrorCode = z.infer<typeof ListingErrorCode>;
