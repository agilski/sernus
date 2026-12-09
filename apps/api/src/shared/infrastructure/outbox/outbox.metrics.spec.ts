import { createTestMeter } from '../metrics/testing.js';
import { registerOutboxMetrics } from './outbox.metrics.js';

describe('registerOutboxMetrics', () => {
  it('reports the age of the oldest unpublished event in seconds (outbox lag alert)', async () => {
    const { meter, points } = createTestMeter();
    registerOutboxMetrics(meter, { oldestUnpublishedAgeMs: () => Promise.resolve(42_500) });
    const [point] = await points('sernus.outbox.oldest_unpublished_age');
    expect(point?.value).toBe(42.5);
  });

  it('reports 0 when the outbox is drained', async () => {
    const { meter, points } = createTestMeter();
    registerOutboxMetrics(meter, { oldestUnpublishedAgeMs: () => Promise.resolve(0) });
    const [point] = await points('sernus.outbox.oldest_unpublished_age');
    expect(point?.value).toBe(0);
  });
});
