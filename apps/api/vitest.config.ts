import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    // Reported, not gated (architecture.md → Testing). CI shows the summary on each run.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/generated/**', '**/*.spec.ts', 'src/main.ts', 'src/worker.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
    },
  },
});
