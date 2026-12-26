import { defineConfig } from '@playwright/test';

// Browser tests against the built extension. `npm run test:e2e` builds first,
// so they never run against a stale build.
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  // A retry records a trace to debug from. A test that needed one is reported
  // as flaky, not hidden.
  retries: process.env.CI ? 1 : 0,
  // One browser at a time on CI: skip silence and A-B loop depend on playback
  // keeping up with real time.
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI
    ? [['github'], ['list'], ['html', { open: 'never' }]]
    : 'list',
  use: { trace: 'on-first-retry' },
});
