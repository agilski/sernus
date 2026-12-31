import type { BookingStatus } from '@sernus/contracts';
import type { Booking, RescheduleRequest, StatusChange } from '../../domain/booking.js';

export const BOOKING_REPOSITORY = Symbol('BookingRepository');

/**
 * A page of bookings (the read lists): one owner (`customerId` or `orgId`), optionally only `ids`,
 * matching any clause (a status; for Booked, `waiting` true/false for with/without a waiting
 * reschedule request), ordered by start then id, after the previous page's last one.
 */
export interface BookingListQuery {
  customerId?: string;
  orgId?: string;
  ids?: readonly string[];
  match: readonly { status: BookingStatus; waiting?: boolean }[];
  order: 'asc' | 'desc';
  after?: { startsAt: Date; id: string };
  limit: number;
}

/** A status change with its booking, for the updates feed. */
export interface BookingChangeRow extends StatusChange {
  bookingId: string;
}

/**
 * The updates feed: changes of one owner's bookings (`customerId`, or `orgId` with optional
 * `bookingIds`), strictly after (`at`, `id`), oldest first.
 */
export interface BookingChangesQuery {
  customerId?: string;
  orgId?: string;
  bookingIds?: readonly string[];
  after: { at: Date; id: string };
  limit: number;
}

/** The last status change, to name who moved a booking first when a save loses its version check. */
export type LastChange = Pick<StatusChange, 'actorKind' | 'actorId' | 'actorRole' | 'at'>;

/**
 * Bookings with their status history and outbox events, written in one transaction (joining the
 * caller's unit of work when there is one, so a booking and its slot hold commit together).
 */
export interface BookingRepository {
  /** Throws ONGOING_SERVICE when the customer already has one going with this business (the index). */
  create(booking: Booking): Promise<void>;
  /** False when the booking's version moved on since it was loaded; nothing was written. */
  save(booking: Booking): Promise<boolean>;
  /** Writes the booking's pending events to the outbox only (no version bump, no history). */
  announce(booking: Booking): Promise<void>;
  get(id: string): Promise<Booking | null>;
  lastChange(bookingId: string): Promise<LastChange | null>;
  /** The customer's booking or quote still going with this business, if any (one at a time). */
  ongoingFor(customerId: string, orgId: string): Promise<string | null>;
  hasOngoing(customerId: string): Promise<boolean>;
  /** How many of the customer's bookings are in each status (statuses with none are left out). */
  statusCountsOf(customerId: string): Promise<Map<BookingStatus, number>>;
  /** The business's Completed bookings, Standard and Quote (the profile's Jobs done). */
  completedCountOf(orgId: string): Promise<number>;
  list(query: BookingListQuery): Promise<Booking[]>;
  /** The status history of these bookings, oldest first. */
  histories(bookingIds: readonly string[]): Promise<Map<string, StatusChange[]>>;
  /** One status change with whose booking it is; null when unknown. */
  changeOf(changeId: string): Promise<{ bookingId: string; customerId: string; orgId: string; at: Date } | null>;
  changesAfter(query: BookingChangesQuery): Promise<BookingChangeRow[]>;
  /** The booking's latest reschedule request in any status (its banner), if any. */
  latestReschedule(bookingId: string): Promise<RescheduleRequest | null>;
  /** Whether a service has bookings not finished yet (not completed, cancelled or expired). */
  serviceInUse(serviceId: string): Promise<boolean>;
  /** A service's bookings waiting for the provider's answer (Pending, a quote request, or a reschedule request), oldest first, at most `limit`. */
  awaitingAnswer(serviceId: string, limit: number): Promise<string[]>;
  /** A business's work not confirmed yet (Pending, a quote request, a sent quote, Deposit due), oldest first (13.3). */
  /** The customer's Pending bookings, quote requests, sent quotes and unpaid deposits, oldest first (a ban, 13.3). */
  unconfirmedOfCustomer(customerId: string): Promise<string[]>;
  unconfirmedOf(orgId: string): Promise<string[]>;
  /** Pending bookings and quote requests whose auto-cancel time has passed (the safety sweep), oldest start first. */
  pendingPastDeadline(now: Date, limit: number): Promise<string[]>;
  /** Quote sent bookings whose latest quote is past its expiry (the safety sweep, 12.2). */
  quotesPastExpiry(now: Date, limit: number): Promise<string[]>;
  /** Deposit due bookings past their deadline with no proof waiting (12.3), oldest deadline first. */
  depositsPastDue(now: Date, limit: number): Promise<string[]>;
  /** Reschedule requests still waiting past their answer time (the safety sweep), oldest first. */
  reschedulesPastAnswer(now: Date, limit: number): Promise<{ bookingId: string; requestId: string }[]>;
}
