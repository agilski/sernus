import type { BriefFieldDefinition, ServiceType, SlotReleaseReason } from '@sernus/contracts';

/** A service as Book Now needs it (catalog's exported lookup); null when deleted or unknown. */
export interface BookableService {
  id: string;
  orgId: string;
  type: ServiceType;
  title: string;
  /** Standard services: the price per unit (whole Rupiah). */
  unitPrice: number | null;
  durationKind: 'hours' | 'full_day';
  durationHours: number | null;
  maxQuantity: number;
  /** Quote services: days of notice before the first date (12.1). */
  minimumNoticeDays: number | null;
  active: boolean;
}
export interface BookingServices {
  forBooking(serviceId: string): Promise<BookableService | null>;
  /** The category's quote brief questions (12.1); none for an unknown category. */
  briefFieldsOf(categoryId: string | null): Promise<BriefFieldDefinition[]>;
}
export const BOOKING_SERVICES = Symbol('BookingServices');

/** The business (providers' exported gate): null unless live; whether it serves a map point, its category and time zone. */
export interface BookingProviders {
  /** Null unless live. `acceptingBookings`: false while its bookings are paused for an unpaid admin fee statement (13.2). */
  forBooking(orgId: string, point: { lat: number; lng: number }): Promise<{ servesPoint: boolean; categoryId: string | null; timeZone: string; acceptingBookings: boolean } | null>;
  /** Businesses' names and time zones, any status (the lists); unknown ones left out. */
  summariesOf(orgIds: readonly string[]): Promise<Map<string, { name: string | null; timeZone: string }>>;
  /** Suspended by Sernus right now (13.3). */
  isSuspended(orgId: string): Promise<boolean>;
}
export const BOOKING_PROVIDERS = Symbol('BookingProviders');

/** The team (providers' exported TeamRoster): names for who does the job, and a user's membership id. */
export interface BookingTeam {
  members(orgId: string): Promise<{ memberId: string; name: string | null }[]>;
  memberIdOf(orgId: string, userId: string): Promise<string | null>;
}
export const BOOKING_TEAM = Symbol('BookingTeam');

/** The customer (identity's exported directory). */
export interface BookingCustomers {
  /** Their own saved address with this id; null for anyone else's or a removed one. */
  savedAddress(userId: string, addressId: string): Promise<{ address: string; lat: number; lng: number } | null>;
  /** Saves a new address; false when they already have the most allowed. */
  saveAddress(userId: string, address: { label: string; address: string; lat: number; lng: number }): Promise<boolean>;
  /** Banned by Sernus (support, later): a banned customer can't book. */
  isBanned(userId: string): Promise<boolean>;
}
export const BOOKING_CUSTOMERS = Symbol('BookingCustomers');

export type HoldTime = { start: Date; hours: number } | { date: string; allDay: true };

/** Slots (scheduling's exported services). */
export interface BookingSlots {
  /** Takes the time for the booking inside the caller's unit of work, re-checked under the business's lock. */
  hold(bookingId: string, orgId: string, time: HoldTime): Promise<'held' | 'taken' | 'not_offered'>;
  release(bookingId: string, reason: SlotReleaseReason): Promise<boolean>;
  /** Holds a quote's days (12.3) in the caller's unit of work, or names the days nobody is free; nothing held then. */
  holdDays(bookingId: string, orgId: string, days: readonly { date: string; start: Date; end: Date }[]): Promise<{ result: 'held' } | { result: 'taken'; dates: string[] } | { result: 'not_offered' }>;
  /** Whether the booking could move to this time (its own time not counting); no lock, nothing held. */
  check(bookingId: string, time: HoldTime): Promise<'free' | 'taken' | 'not_offered' | 'no_hold'>;
  /** Moves the booking's hold to this time under the business's lock, in the caller's unit of work. */
  move(bookingId: string, time: HoldTime): Promise<'moved' | 'taken' | 'not_offered' | 'no_hold'>;
  /** A day's opening and closing (UTC), for a full-day booking's times; null when closed or unknown. */
  openingOn(orgId: string, date: string): Promise<{ opens: Date; closes: Date } | null>;
}
export const BOOKING_SLOTS = Symbol('BookingSlots');

/** The form's photo (media's exported service): attached to the booking in the caller's unit of work. */
export interface BookingPhotos {
  /** False when it isn't the customer's own uploaded booking photo, free to use. */
  attach(mediaId: string, by: string, bookingId: string): Promise<boolean>;
}
export const BOOKING_PHOTOS = Symbol('BookingPhotos');

/** A quote request's reference files (media's exported service, purpose `brief_file`), on the booking. */
export interface BookingBriefFiles {
  /** Attaches them all in the caller's unit of work; false when one isn't the customer's own uploaded brief file, free to use (or already on this booking). */
  attach(mediaIds: readonly string[], by: string, bookingId: string): Promise<boolean>;
  /** Deletes files taken out of the brief (after the change committed). */
  remove(mediaIds: readonly string[]): Promise<void>;
}
export const BOOKING_BRIEF_FILES = Symbol('BookingBriefFiles');

/** Scheduling's exported availability (12.2): the days nobody who takes jobs is free for these times (a warning when sending a quote). */
export interface BookingTeamTime {
  busyDates(orgId: string, days: readonly { date: string; start: Date; end: Date }[]): Promise<string[]>;
}
export const BOOKING_TEAM_TIME = Symbol('BookingTeamTime');

/** Each business's one saved quote terms text (12.2); saving replaces it. Joins the caller's unit of work. */
export interface SavedTermsStore {
  get(orgId: string): Promise<{ body: string; updatedAt: Date; updatedBy: string } | null>;
  save(orgId: string, body: string, by: string, at: Date): Promise<void>;
}
export const SAVED_TERMS = Symbol('SavedTermsStore');
