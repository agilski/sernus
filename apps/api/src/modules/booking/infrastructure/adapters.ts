import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ADMIN_FEE_RUPIAH } from '@sernus/contracts';
import type { Env } from '../../../config/env.js';
import { AccountDirectory } from '../../identity/application/account-directory.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { AccountNames, AdminFeePolicy, ReferenceCounter } from '../application/ports/booking-support.port.js';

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
