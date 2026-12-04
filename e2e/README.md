# Click-through tests

Real-browser tests for the paths that matter most: signing in, clocking in, creating a task, and payroll.

```bash
# once
npx playwright install chromium

# each run (DEV test account; never a real person's login)
E2E_EMAIL=dev-admin@example.test E2E_PASSWORD=… npm run e2e
```

- The dev server is started for you, or reused if it's already running on port 3000.
- They run against the **dev database** (your local `.env`). The setup refuses to run against the live site.
- Clock-in is mocked in the browser, so nothing is saved. The task test deletes the one task it makes.
- To run against the staging site instead: `E2E_BASE_URL=https://<staging-url> E2E_EMAIL=… E2E_PASSWORD=… npm run e2e`.
