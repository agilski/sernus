import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ADMIN_FEE_RUPIAH } from '@sernus/contracts';
import type { Env } from '../../../config/env.js';
import { AccountDirectory } from '../../identity/application/account-directory.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { SlotReleaseReason } from '@sernus/contracts';
import { DomainError } from '../../../shared/domain/errors.js';
import { CatalogLookup } from '../../catalog/application/catalog-lookup.js';
import { CustomerDirectory } from '../../identity/application/customer-directory.js';
import { MediaService } from '../../media/application/media.service.js';
import { ProviderBookingGate } from '../../providers/application/provider-booking-gate.js';
import { ProviderDirectory } from '../../providers/application/provider-directory.js';
import { TeamRoster } from '../../providers/application/team-roster.js';
import { AvailabilityService } from '../../scheduling/application/availability.service.js';
import { SlotHolds } from '../../scheduling/application/slot-holds.service.js';
import type { AccountNames, AdminFeePolicy, ReferenceCounter } from '../application/ports/booking-support.port.js';
import type { EvidenceSources } from '../application/ports/job-evidence.port.js';
import type { BookingBriefFiles, BookingCustomers, BookingPhotos, BookingTeamTime, SavedTermsStore, BookingProviders, BookingServices, BookingSlots, BookingTeam, HoldTime } from '../application/ports/booking-sources.port.js';
import type { NoShowPhotos } from '../application/no-show.use-case.js';

/** Rp 5.000, waived while `ADMIN_FEE_WAIVED` is on (the default during the early launch). */
@Injectable()
export class ConfiguredAdminFee implements AdminFeePolicy {
  constructor(private readonly config: ConfigService<Env, true>) {}

  current() {
    return { amount: ADMIN_FEE_RUPIAH, waived: this.config.get('ADMIN_FEE_WAIVED', { infer: true }) };
  }
}

/**
 * One row per month in `booking.reference_counters`. The upsert locks the month's row until the
 * booking's transaction commits, so numbers come out in order, without gaps or repeats; bookings
 * made at the same moment wait for each other for that long.
 */
@Injectable()
export class PrismaReferenceCounter implements ReferenceCounter {
  constructor(private readonly tx: PrismaTransactions) {}

  async next(month: string) {
    if (!this.tx.transaction) throw new Error('Take a booking reference inside a unit of work');
    const [row] = await this.tx.client.$queryRaw<{ last: number }[]>`
      INSERT INTO booking.reference_counters (month, last) VALUES (${month}, 1)
      ON CONFLICT (month) DO UPDATE SET last = booking.reference_counters.last + 1
      RETURNING last`;
    return row!.last;
  }
}

/** Identity's exported AccountDirectory, behind the booking module's port. */
@Injectable()
export class BookingAccountNamesAdapter implements AccountNames {
  constructor(private readonly directory: AccountDirectory) {}

  namesOf(userIds: readonly string[]) {
    return this.directory.namesOf(userIds);
  }
}

/** Catalog's exported lookup, behind Book Now's port. */
@Injectable()
export class BookingServicesAdapter implements BookingServices {
  constructor(private readonly catalog: CatalogLookup) {}

  forBooking(serviceId: string) {
    return this.catalog.serviceForBooking(serviceId);
  }

  briefFieldsOf(categoryId: string | null) {
    return this.catalog.briefFieldsOf(categoryId);
  }
}

/** Providers' exported gate (live, and whether it serves the address) and directory (names, time zones). */
@Injectable()
export class BookingProvidersAdapter implements BookingProviders {
  constructor(
    private readonly gate: ProviderBookingGate,
    private readonly directory: ProviderDirectory,
  ) {}

  forBooking(orgId: string, point: { lat: number; lng: number }) {
    return this.gate.forBooking(orgId, point);
  }

  summariesOf(orgIds: readonly string[]) {
    return this.directory.summariesOf(orgIds);
  }

  isSuspended(orgId: string) {
    return this.directory.isSuspended(orgId);
  }
}

/** Providers' exported TeamRoster: operator names, and a user's membership (My jobs). */
@Injectable()
export class BookingTeamAdapter implements BookingTeam {
  constructor(private readonly roster: TeamRoster) {}

  members(orgId: string) {
    return this.roster.members(orgId);
  }

  memberIdOf(orgId: string, userId: string) {
    return this.roster.memberIdOf(orgId, userId);
  }
}

/**
 * Identity's customer directory. Nobody is banned yet: bans come with the Sernus admin backend (Phase 13),
 * which will answer `isBanned` here.
 */
@Injectable()
export class BookingCustomersAdapter implements BookingCustomers {
  constructor(private readonly directory: CustomerDirectory) {}

  async savedAddress(userId: string, addressId: string) {
    const found = await this.directory.addressOf(userId, addressId);
    return found ? { address: found.address, lat: found.lat, lng: found.lng } : null;
  }

  saveAddress(userId: string, address: { label: string; address: string; lat: number; lng: number }) {
    return this.directory.saveAddress(userId, address);
  }

  async isBanned() {
    return false;
  }
}

/** Scheduling's slot holds and opening hours. */
@Injectable()
export class BookingSlotsAdapter implements BookingSlots {
  constructor(
    private readonly holds: SlotHolds,
    private readonly availability: AvailabilityService,
  ) {}

  hold(bookingId: string, orgId: string, time: HoldTime) {
    return this.holds.hold('allDay' in time ? { bookingId, orgId, date: time.date, allDay: true } : { bookingId, orgId, start: time.start, hours: time.hours });
  }

  release(bookingId: string, reason: SlotReleaseReason) {
    return this.holds.release(bookingId, reason);
  }

  holdDays(bookingId: string, orgId: string, days: readonly { date: string; start: Date; end: Date }[]) {
    return this.holds.holdDays(bookingId, orgId, days);
  }

  check(bookingId: string, time: HoldTime) {
    return this.holds.check(bookingId, time);
  }

  /** A Pending booking's hold: nobody is pinned to it yet, so only the slot outcomes can come back. */
  async move(bookingId: string, time: HoldTime) {
    const { result } = await this.holds.move(bookingId, time);
    if (result === 'moved' || result === 'taken' || result === 'not_offered' || result === 'no_hold') return result;
    throw new Error(`Moving an unassigned hold returned ${result}`);
  }

  openingOn(orgId: string, date: string) {
    return this.availability.openingOn(orgId, date);
  }
}

/** Media's attach (12.1): the customer's own uploaded `brief_file`s, not used elsewhere; remove deletes them. */
@Injectable()
export class BookingBriefFilesAdapter implements BookingBriefFiles {
  constructor(private readonly media: MediaService) {}

  async attach(mediaIds: readonly string[], by: string, bookingId: string) {
    try {
      for (const id of mediaIds) await this.media.attach(id, { by, purposes: ['brief_file'], subject: { type: BOOKING_MEDIA_SUBJECT, id: bookingId } });
      return true;
    } catch (error) {
      // Not found, not theirs, the wrong purpose, not uploaded, used elsewhere or changed meanwhile.
      if (error instanceof DomainError) return false;
      throw error;
    }
  }

  async remove(mediaIds: readonly string[]) {
    for (const id of mediaIds) await this.media.remove(id);
  }
}

/** Media's attach: the customer's own uploaded `booking_photo`, not used elsewhere. */
@Injectable()
export class BookingPhotosAdapter implements BookingPhotos {
  constructor(private readonly media: MediaService) {}

  async attach(mediaId: string, by: string, bookingId: string) {
    try {
      await this.media.attach(mediaId, { by, purposes: ['booking_photo'], subject: { type: BOOKING_MEDIA_SUBJECT, id: bookingId } });
      return true;
    } catch (error) {
      // Not found, not theirs, the wrong purpose, not uploaded, used elsewhere or changed meanwhile.
      if (error instanceof DomainError) return false;
      throw error;
    }
  }
}

/** Media subject type of a booking's files (the form photo now; work evidence and proofs later). */
export const BOOKING_MEDIA_SUBJECT = 'booking';

/** Media subject type of a job's work evidence photos (8.2): its own rule (the customer from Finished on). */
export const EVIDENCE_MEDIA_SUBJECT = 'booking_evidence';

/** Media subject type of the "Customer not there" photo (8.3): Sernus, the Owner and Admins, the member on the job, and the booking's customer. */
export const NO_SHOW_MEDIA_SUBJECT = 'booking_no_show';

/** Media's attach for the no-show photo: the member's own `work_evidence` photo, uploaded from arriving on, not used elsewhere. */
@Injectable()
export class NoShowPhotosAdapter implements NoShowPhotos {
  constructor(private readonly media: MediaService) {}

  async attach(mediaId: string, by: string, bookingId: string, uploadedFrom: Date) {
    try {
      await this.media.attach(mediaId, { by, purposes: ['work_evidence'], subject: { type: NO_SHOW_MEDIA_SUBJECT, id: bookingId }, uploadedFrom });
      return true;
    } catch (error) {
      if (error instanceof DomainError) return false;
      throw error;
    }
  }
}

/** The category rule (providers' category, catalog's rules) and media for work evidence. */
@Injectable()
export class EvidenceSourcesAdapter implements EvidenceSources {
  constructor(
    private readonly directory: ProviderDirectory,
    private readonly catalog: CatalogLookup,
    private readonly media: MediaService,
  ) {}

  async photosRequired(orgId: string) {
    return this.catalog.evidencePhotosRequired(await this.directory.categoryOf(orgId));
  }

  async attach(mediaId: string, by: string, bookingId: string) {
    try {
      await this.media.attach(mediaId, { by, purposes: ['work_evidence'], subject: { type: EVIDENCE_MEDIA_SUBJECT, id: bookingId } });
      return true;
    } catch (error) {
      // Not found, not theirs, the wrong purpose, not uploaded, used elsewhere or changed meanwhile.
      if (error instanceof DomainError) return false;
      throw error;
    }
  }

  remove(mediaId: string) {
    return this.media.remove(mediaId);
  }

  views(bookingId: string, mediaIds: readonly string[]) {
    return this.media.attachedPhotos(EVIDENCE_MEDIA_SUBJECT, mediaIds.map((mediaId) => ({ mediaId, subjectId: bookingId })), ['work_evidence']);
  }
}

/** Scheduling's assign pickers (12.2): a day is busy when nobody who takes jobs could do it then (days off, jobs, holds). */
@Injectable()
export class BookingTeamTimeAdapter implements BookingTeamTime {
  constructor(private readonly availability: AvailabilityService) {}

  async busyDates(orgId: string, days: readonly { date: string; start: Date; end: Date }[]) {
    const busy: string[] = [];
    for (const day of days) {
      const candidates = await this.availability.candidates(orgId, { start: day.start, end: day.end });
      if (!candidates?.some((c) => c.available)) busy.push(day.date);
    }
    return busy;
  }
}

/** `booking.saved_terms`: one row per business, upserted in the caller's unit of work. */
@Injectable()
export class PrismaSavedTerms implements SavedTermsStore {
  constructor(private readonly tx: PrismaTransactions) {}

  async get(orgId: string) {
    const row = await this.tx.client.savedTerms.findUnique({ where: { orgId } });
    return row ? { body: row.body, updatedAt: row.updatedAt, updatedBy: row.updatedBy } : null;
  }

  async save(orgId: string, body: string, by: string, at: Date) {
    await this.tx.client.savedTerms.upsert({ where: { orgId }, create: { orgId, body, updatedAt: at, updatedBy: by }, update: { body, updatedAt: at, updatedBy: by } });
  }
}
