import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Files share one database and outbox (the outbox age is global), so run them one at a time.
    fileParallelism: false,
    // Tests publish the outbox themselves (OutboxRelay.publishPending), so the worker's poll is off.
    env: { OUTBOX_POLL_INTERVAL_MS: '0' },
  },
});
