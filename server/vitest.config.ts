import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    // Most PostgreSQL tests (269 of 484 files) migrate a fresh schema inside
    // the test body (~1.3 s of 86 migrations on a hosted runner), so a typical
    // test takes 2.5 s and a slow runner crossed Vitest's 5 s default on
    // 2026-12-15 (PR #706, #707). Explicit per-test timeouts still win.
    testTimeout: 8_000,
  },
});
