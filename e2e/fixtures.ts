import { test as base, expect } from '@playwright/test';

/** Every test starts with the daily ID-card drop already "seen", so it doesn't cover the page. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      try { localStorage.setItem('di-card-drop', new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })); } catch { /* ignore */ }
    });
    await use(page);
  },
});

export { expect };
