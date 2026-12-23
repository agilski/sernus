import { Injectable } from '@nestjs/common';
import type { ChatPhoto } from '@sernus/contracts';
import { BookingCards } from '../../booking/application/booking-cards.js';
import { AccountDirectory } from '../../identity/application/account-directory.js';
import { CustomerDirectory } from '../../identity/application/customer-directory.js';
import { MediaService } from '../../media/application/media.service.js';
import { ProviderDirectory } from '../../providers/application/provider-directory.js';
import { TeamRoster } from '../../providers/application/team-roster.js';
import type { ChatBookings, ChatPeople, ChatPhotos } from '../application/ports/chat.ports.js';

/** Media subject type of chat photos: each is attached to its message. */
export const CHAT_PHOTO_SUBJECT = 'chat_message';

@Injectable()
export class ChatBookingsAdapter implements ChatBookings {
  constructor(private readonly cards: BookingCards) {}

  cardsOf(bookingIds: readonly string[]) {
    return this.cards.cardsOf(bookingIds);
  }

  openWith(customerId: string, orgId: string) {
    return this.cards.openWith(customerId, orgId);
  }
}

@Injectable()
export class ChatPeopleAdapter implements ChatPeople {
  constructor(
    private readonly accounts: AccountDirectory,
    private readonly providers: ProviderDirectory,
    private readonly roster: TeamRoster,
    private readonly customers: CustomerDirectory,
  ) {}

  namesOf(userIds: readonly string[]) {
    return this.accounts.namesOf(userIds);
  }

  async providerNamesOf(orgIds: readonly string[]) {
    const found = await this.providers.summariesOf(orgIds);
    return new Map(orgIds.map((id) => [id, found.get(id)?.name ?? null]));
  }

  isLive(orgId: string) {
    return this.providers.isLive(orgId);
  }

  isBanned(userId: string) {
    return this.customers.isBanned(userId);
  }

  userIdOf(orgId: string, memberId: string) {
    return this.roster.userIdOf(orgId, memberId);
  }

  memberIdOf(orgId: string, userId: string) {
    return this.roster.memberIdOf(orgId, userId);
  }
}

@Injectable()
export class ChatPhotosAdapter implements ChatPhotos {
  constructor(private readonly media: MediaService) {}

  attach(mediaId: string, by: string, messageId: string) {
    return this.media.attach(mediaId, { by, purposes: ['chat_photo'], subject: { type: CHAT_PHOTO_SUBJECT, id: messageId } });
  }

  photosOf(items: readonly { mediaId: string; messageId: string }[]): Promise<Map<string, ChatPhoto>> {
    return this.media.attachedPhotos(
      CHAT_PHOTO_SUBJECT,
      items.map((i) => ({ mediaId: i.mediaId, subjectId: i.messageId })),
      ['chat_photo'],
    );
  }
}
