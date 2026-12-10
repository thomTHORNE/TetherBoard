import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // A stray .only would silently shrink the suite.
    allowOnly: false,
    environment: 'happy-dom',
    // Unit tests and the harness self-tests; e2e specs belong to Playwright.
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/e2e/**', 'node_modules/**', 'dist/**'],
  },
});
