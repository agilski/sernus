import type { ServiceType, SlotReleaseReason } from '@sernus/contracts';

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
  active: boolean;
}
export interface BookingServices {
  forBooking(serviceId: string): Promise<BookableService | null>;
}
export const BOOKING_SERVICES = Symbol('BookingServices');

/** The business (providers' exported gate): null unless live; whether it serves a map point. */
export interface BookingProviders {
  forBooking(orgId: string, point: { lat: number; lng: number }): Promise<{ servesPoint: boolean } | null>;
  /** Businesses' names and time zones, any status (the lists); unknown ones left out. */
  summariesOf(orgIds: readonly string[]): Promise<Map<string, { name: string | null; timeZone: string }>>;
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
