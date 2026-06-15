import { defineConfig } from '@playwright/test';

// Runs the production build, with the security headers Vercel sends, against a real backend and database.
// ./run.sh test starts all of it.
export default defineConfig({
  testDir: 'e2e',
  workers: 1, // the flows share one database
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  use: {
    baseURL: process.env.E2E_URL ?? 'http://localhost:5273',
    timezoneId: 'America/New_York', // not the clinic's zone, on purpose
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chrome', use: { browserName: 'chromium', channel: process.env.CI ? undefined : 'chrome' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
});
