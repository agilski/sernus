import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Tests publish the outbox themselves (OutboxRelay.publishPending), so the worker's poll is off.
    env: { OUTBOX_POLL_INTERVAL_MS: '0' },
  },
});
