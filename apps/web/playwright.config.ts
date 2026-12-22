import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 2,
  // Opening a browser alone can take 20 seconds on the 8 GB development computer.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: 'http://localhost:3100',
    // Windows has Edge already; the build server installs Chromium.
    channel: process.env.CI ? undefined : 'msedge',
  },
  webServer: [
    { command: 'node tests/e2e/fake-supabase.mjs', url: 'http://localhost:3199', reuseExistingServer: false },
    // Tests run against the production build: npm run build comes first.
    {
      // The output goes to a file, where errors.spec.ts looks for the log lines.
      command: 'npx next start -p 3100 > .next/e2e.log 2>&1',
      url: 'http://localhost:3100/ar',
      reuseExistingServer: false,
      env: {
        SITE_URL: 'http://localhost:3100',
        SUPABASE_URL: 'http://localhost:3199',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      },
    },
  ],
});
