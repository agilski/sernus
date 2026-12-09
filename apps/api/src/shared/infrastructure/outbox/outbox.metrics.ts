import type { Meter } from '@opentelemetry/api';
import type { OutboxRelay } from './outbox.relay.js';

/** `sernus.outbox.oldest_unpublished_age`: seconds the oldest unpublished event has waited (outbox lag alert). */
export const registerOutboxMetrics = (meter: Meter, relay: Pick<OutboxRelay, 'oldestUnpublishedAgeMs'>): void => {
  meter
    .createObservableGauge('sernus.outbox.oldest_unpublished_age', {
      description: 'Age of the oldest unpublished outbox event',
      unit: 's',
    })
    .addCallback(async (result) => {
      result.observe((await relay.oldestUnpublishedAgeMs()) / 1000);
    });
};
