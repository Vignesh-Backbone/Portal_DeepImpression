import { chromium, type FullConfig } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Signs in once with the test account and saves the session for every test.
 * Refuses to run against the live site, so a test can never touch real data.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = (config.projects[0].use.baseURL as string) ?? 'http://localhost:3000';
  if (/desk\.deepimpression\.in/.test(baseURL)) throw new Error('E2E tests must not run against the live portal. Use the dev server or the staging site.');

  const email = process.env.E2E_EMAIL, password = process.env.E2E_PASSWORD;
  if (!email || !password) throw new Error('Set E2E_EMAIL and E2E_PASSWORD to the DEV test account (see e2e/README.md).');

  const statePath = path.join(__dirname, '.auth', 'state.json');
  fs.mkdirSync(path.dirname(statePath), { recursive: true });

  const browser = await chromium.launch();
  const page = await browser.newPage({ baseURL });
  await page.goto('/login');
  await page.getByPlaceholder('you@company.com').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 90_000 });
  await page.context().storageState({ path: statePath });
  await browser.close();
}
