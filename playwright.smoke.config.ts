import { defineConfig } from '@playwright/test';

// Smoke checks against public sites. `npm run test:smoke` builds first.
export default defineConfig({
  testDir: 'smoke',
  forbidOnly: !!process.env.CI,
  // Real sites are slow and sometimes fail for no reason of ours.
  retries: 2,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI
    ? [['github'], ['list'], ['html', { open: 'never' }]]
    : 'list',
  use: { trace: 'retain-on-failure' },
});
