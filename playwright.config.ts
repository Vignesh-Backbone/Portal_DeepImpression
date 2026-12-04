import { defineConfig, devices } from '@playwright/test';

/**
 * Click-through tests for the portal's most important paths (sign-in, clock-in, creating a task, payroll).
 *
 * Run against the local dev server and the DEV database only:
 *   E2E_EMAIL=… E2E_PASSWORD=… npm run e2e
 * The dev server is started for you (or reused if it's already running on :3000).
 * Never point E2E_BASE_URL at the live site: the task test creates (and then deletes) a task.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL,
    storageState: 'e2e/.auth/state.json',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: 'npm run dev',
    url: 'http://localhost:3000/login',
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
