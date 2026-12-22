import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: 'http://localhost:3100',
    // Windows has Edge already; the build server installs Chromium.
    channel: process.env.CI ? undefined : 'msedge',
  },
  // Tests run against the production build: npm run build comes first.
  webServer: { command: 'npx next start -p 3100', url: 'http://localhost:3100/ar', reuseExistingServer: false },
});
