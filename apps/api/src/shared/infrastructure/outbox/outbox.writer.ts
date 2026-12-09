import { Injectable } from '@nestjs/common';
import type { DomainEvent } from '../../domain/domain-event.js';
import { newId } from '../../domain/id.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { currentRequestId } from '../request-context/request-context.js';

/**
 * Writes domain events to `platform.outbox_events` inside the caller's transaction, so an
 * event exists exactly when its state change does:
 *
 *   await prisma.$transaction(async (tx) => {
 *     await tx.booking.update(…);
 *     await outbox.append(tx, booking.pullEvents());
 *   });
 */
@Injectable()
export class OutboxWriter {
  async append(tx: Prisma.TransactionClient, events: readonly DomainEvent[]): Promise<void> {
    if (events.length === 0) return;
    const requestId = currentRequestId() ?? null;
    await tx.outboxEvent.createMany({
      data: events.map((event) => ({
        id: newId(),
        type: event.type,
        payload: event.payload as Prisma.InputJsonValue,
        occurredAt: event.occurredAt,
        requestId,
      })),
    });
  }
}
