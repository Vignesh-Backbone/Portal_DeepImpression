import { test, expect } from './fixtures';

test.describe('core paths', () => {
  test('sign-in lands on the dashboard with the main tiles', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { level: 1 }).filter({ hasText: /,/ })).toBeVisible(); // "Good morning, Dev"
    await expect(page.locator('header a[href="/tasks"]')).toBeVisible(); // the Tasks button in the top bar
    // Dashboard numbers link to their pages
    await expect(page.locator('main a[href="/tasks"]').first()).toBeVisible();
  });

  test('clock-in: swiping the card sends a clock-in (server mocked, nothing saved)', async ({ page }) => {
    // Pretend the person hasn't clocked in today, and capture the clock-in call instead of saving it
    await page.route('**/api/attendance/today', (route) => route.fulfill({
      json: { attendanceMode: 'CLOCK_IN', data: null, sessions: [], isActive: false, activeSession: null, totalWorkedMins: 0, totalWorkedDisplay: '0h 0m', firstClockIn: null, lastClockOut: null },
    }));
    let clockedIn = false;
    await page.route('**/api/attendance/clock-in', (route) => {
      clockedIn = true;
      return route.fulfill({ json: { data: { id: 'mock', clockIn: new Date().toISOString() }, clockInAt: new Date().toISOString(), isReturn: false } });
    });

    await page.goto('/dashboard');
    const card = page.getByLabel(/Swipe your ID to clock in/);
    await expect(card).toBeVisible();
    await card.focus();
    await page.keyboard.press('Enter'); // the keyboard path does the same as the swipe
    await expect.poll(() => clockedIn).toBe(true);
    await expect(page.getByText(/Clocked in at/).first()).toBeVisible();
  });

  test('create a task, see it on the board, then delete it', async ({ page, request }) => {
    const title = `E2E task ${Date.now()}`;
    await page.goto('/tasks');
    await page.getByRole('button', { name: /New Item/ }).click();
    await page.getByText('Task', { exact: true }).first().click();

    const dialog = page.getByRole('heading', { name: 'New Task' }).locator('xpath=ancestor::div[.//button[normalize-space()="Create Task"]][1]');
    await dialog.getByPlaceholder('Task title...').fill(title);
    // Client: the first one in the list
    const client = dialog.locator('select').first();
    const firstClient = await client.locator('option').nth(1).getAttribute('value');
    if (firstClient) await client.selectOption(firstClient);
    // Estimate: 30 minutes (the minutes box of the effort input)
    await dialog.getByRole('spinbutton').nth(1).fill('30');

    const created = page.waitForResponse((r) => r.url().endsWith('/api/tasks') && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Create Task' }).click();
    const res = await created;
    expect(res.status(), await res.text()).toBe(201);
    const id = ((await res.json()) as { data: { id: string } }).data.id;

    try {
      await expect(page.getByText(title)).toBeVisible();
    } finally {
      // Clean up only what this test made
      const del = await request.delete(`/api/tasks/${id}`);
      expect(del.ok()).toBeTruthy();
    }
  });

  test('payroll: the admin payroll page lists people and opens the salary window', async ({ page }) => {
    await page.goto('/payroll/admin');
    await expect(page.getByRole('heading', { name: /payroll/i }).first()).toBeVisible();
    // Opening a person's salary window shows the adjustment box (or a clear "no salary set" message)
    const calc = page.getByRole('button', { name: 'Calculate', exact: true }).first(); // one person, never "Calculate All"
    if (await calc.count()) {
      await calc.click();
      await expect(page.getByText(/Adjustment this month|No salary configured|Salary Calculation/).first()).toBeVisible();
    }
  });
});
