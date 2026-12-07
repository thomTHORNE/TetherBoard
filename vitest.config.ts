import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    // Unit tests and the harness self-tests; e2e specs belong to Playwright.
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/e2e/**', 'node_modules/**', 'dist/**'],
    // No unit tests exist yet; an empty suite is not a failure. Remove this
    // once the first unit test lands.
    passWithNoTests: true,
  },
});
