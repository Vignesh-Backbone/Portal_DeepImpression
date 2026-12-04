# Deep Impression Desk: developer setup

This is the code only. It has **no real keys, no real data and no production access**. You run it against your own empty local database with made-up people.

## What you need
- Node 20+ and npm
- Docker (for a local MongoDB), or your own free MongoDB Atlas cluster

## First run

```bash
npm install                      # also runs `prisma generate`
cp .env.example .env             # then fill the values below
docker compose up -d mongo mongo-init   # local MongoDB (needs a replica set; the compose file sets one up)
npm run db:migrate               # creates the collections and indexes (prisma db push)
node scripts/dev-seed.mjs        # makes fake people and prints their passwords once
npm run dev                      # http://localhost:3000
```

### The values in `.env` you must set yourself
| Variable | What to put |
|---|---|
| `DATABASE_URL` | Your local database. **The database name must end in `_dev`**, for example `deepimpression_dev` (the seed script refuses anything else). |
| `AUTH_SECRET`, `NEXTAUTH_SECRET` | Any long random text. Make your own: `openssl rand -base64 32` |
| `CRON_SECRET` | Any random text (16+ characters) |
| `VAULT_KEY`, `DETAILS_KEY` | Any random text. Only used to encrypt the fake data on your machine. |

Leave Google, Slack, Supabase, SMTP and AWS empty. The app runs without them: email, Slack, push alerts, Google Drive and instant notifications simply switch themselves off. Pasted task screenshots use a local `.dev-media/` folder when Drive is not connected.

## Sign in
`node scripts/dev-seed.mjs` prints an admin and a few employee accounts (`dev-admin@example.test` and others) with random passwords. They only work on your `_dev` database.

## Checks before you send work back
```bash
npx tsc --noEmit     # types
npm test             # unit tests
npm run e2e          # click-through tests (needs the dev server and the seed)
```

## Ground rules
- Never commit `.env` or any real key, address or password. `.env` is already git-ignored.
- Never point your copy at the company's live database or Slack, Google or email accounts.
- Do not put real client, employee, payroll or bank information in your database, in tests or in screenshots.
- Work on a branch and open a pull request. Nothing is deployed from your branch. Releases are made by the owner.
- Read `AGENTS.md` and `docs/AGENT_RULES.md` first: this is a newer Next.js with differences from what you may know.

## Where things are
- `src/app/(portal)/...` pages and `src/app/api/...` routes
- `src/lib/...` business rules (most have a `.test.ts` next to them)
- `src/components/...` screens, `src/hooks/...` data fetching
- `prisma/schema.prisma` the database shape (MongoDB through Prisma)
- `mcp-server/` the Claude/AI connector
