import { Injectable } from '@nestjs/common';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { BookingsPauseStore } from '../application/ports/bookings-pause.port.js';

/** Joins the caller's unit of work, so the flag commits with the statement change that decided it. */
@Injectable()
export class PrismaBookingsPauseStore implements BookingsPauseStore {
  constructor(private readonly tx: PrismaTransactions) {}

  async set(orgId: string, paused: boolean) {
    await this.tx.client.providerOrg.updateMany({ where: { id: orgId, bookingsPaused: !paused }, data: { bookingsPaused: paused } });
  }
}
