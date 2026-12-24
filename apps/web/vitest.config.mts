import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Unit and component tests (Vitest + React Testing Library in jsdom). Async Server Components and
// whole pages are covered by Playwright in e2e/ (Vitest can't render async components).
export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    // next-intl imports `next/server` without an extension, which only a bundler resolves.
    server: { deps: { inline: ['next-intl'] } },
  },
});
