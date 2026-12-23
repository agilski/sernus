import { Injectable } from '@nestjs/common';
import { ReviewableBookings } from '../../booking/application/reviewable-bookings.js';
import { AccountDirectory } from '../../identity/application/account-directory.js';
import { ProviderDirectory } from '../../providers/application/provider-directory.js';
import type { ReviewBookings, ReviewPeople, ReviewProviders } from '../application/ports/review.ports.js';

/** Booking's ReviewableBookings. */
@Injectable()
export class ReviewBookingsAdapter implements ReviewBookings {
  constructor(private readonly bookings: ReviewableBookings) {}

  get(bookingId: string) {
    return this.bookings.get(bookingId);
  }
}

/** Identity's account names. */
@Injectable()
export class ReviewPeopleAdapter implements ReviewPeople {
  constructor(private readonly directory: AccountDirectory) {}

  namesOf(userIds: readonly string[]) {
    return this.directory.namesOf(userIds);
  }
}

/** Providers' directory. */
@Injectable()
export class ReviewProvidersAdapter implements ReviewProviders {
  constructor(private readonly directory: ProviderDirectory) {}

  isLive(orgId: string) {
    return this.directory.isLive(orgId);
  }

  async namesOf(orgIds: readonly string[]) {
    const found = await this.directory.summariesOf(orgIds);
    return new Map(orgIds.map((id) => [id, found.get(id)?.name ?? null] as const));
  }
}
