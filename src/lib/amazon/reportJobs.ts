import { gunzipSync } from 'zlib';
import type { AmazonAdAccount } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { adsRequest, AmazonApiError } from './api';
import { getAccessToken } from './connection';
import {
  addDays, duplicateReportId, isColumnError, prepareRows, rollUpWeekly, todayIn, weekStart, windows, type AdsRow,
} from './rows';
import {
  CAMPAIGN_REPULL_DAYS, DAILY_DAYS, KEEP_DAYS, MAX_WINDOW_DAYS, RETENTION_DAYS, requestBody, SPEC_BY_KEY, SPECS, type ReportSpec,
} from './specs';

// Reporting v3 is asynchronous (1-15 minutes per report), so the work is split:
//   queue*      - decide which reports are needed and save them as QUEUED jobs (cheap, no Amazon calls)
//   runWorker   - six daily cron runs (and after a manual sync): submit queued jobs, poll pending ones, download finished files and save the rows
//   housekeep   - roll rows older than 60 days up to weeks (all but campaigns), delete anything older than 13 months

const CREATE_TYPE = 'application/vnd.createasyncreportrequest.v3+json';
const MAX_ATTEMPTS = 3;
const MAX_AGE_MS = 3 * 86_400_000; // give up on a report after 3 days (by age, not by checks: manual syncs check often)
const POLLS_AT_ONCE = 8;   // status questions are small, so ask several at a time
const SUBMITS_AT_ONCE = 3; // Amazon throttles report requests (429), so fewer

type Account = Pick<AmazonAdAccount, 'id' | 'profileId' | 'apiHost' | 'connectionId' | 'timezone'>;

/** The account's data day: yesterday on its own calendar. */
export function dataDayOf(account: Pick<AmazonAdAccount, 'timezone'>, now = new Date()): string {
  return addDays(todayIn(account.timezone, now), -1);
}

interface JobSpec { specKey: string; startDate: string; endDate: string }

async function queue(accountId: string, jobs: JobSpec[], purpose: string): Promise<number> {
  let n = 0;
  for (const j of jobs) {
    // the same report already waiting or done today is not asked for again
    const same = await prisma.amazonReportJob.findFirst({
      where: { accountId, specKey: j.specKey, startDate: j.startDate, endDate: j.endDate, status: { in: ['QUEUED', 'PENDING'] } },
      select: { id: true },
    });
    if (same) continue;
    await prisma.amazonReportJob.create({ data: { accountId, ...j, purpose } });
    n++;
  }
  return n;
}

/** Every morning: yesterday for every level, and the last 14 days again for campaigns (late-attributed sales). */
export function dailyJobs(dataDay: string): JobSpec[] {
  return SPECS.map((s) => ({
    specKey: s.key,
    startDate: s.level === 'CAMPAIGN' ? addDays(dataDay, -(CAMPAIGN_REPULL_DAYS - 1)) : dataDay,
    endDate: dataDay,
  }));
}

/** First connect: as far back as Amazon keeps (SP 90, SB 60, SD 60 days), in windows of at most 31 days. */
export function backfillJobs(dataDay: string): JobSpec[] {
  return SPECS.flatMap((s) => windows(addDays(dataDay, -(RETENTION_DAYS[s.adType] - 1)), dataDay, MAX_WINDOW_DAYS)
    .map((w) => ({ specKey: s.key, ...w })));
}

/** A manual pull of the last `days` days (max 90), every level. */
export function manualJobs(dataDay: string, days: number): JobSpec[] {
  const from = addDays(dataDay, -(Math.min(90, Math.max(1, days)) - 1));
  return SPECS.flatMap((s) => {
    const oldest = addDays(dataDay, -(RETENTION_DAYS[s.adType] - 1));
    return windows(from < oldest ? oldest : from, dataDay, MAX_WINDOW_DAYS).map((w) => ({ specKey: s.key, ...w }));
  });
}

export async function queueDailyForAll(now = new Date()): Promise<{ accounts: number; queued: number; backfills: number }> {
  const accounts = await prisma.amazonAdAccount.findMany({ where: { isEnabled: true } });
  let queued = 0, backfills = 0;
  for (const a of accounts) {
    const day = dataDayOf(a, now);
    queued += await queue(a.id, dailyJobs(day), 'daily');
    if (!a.backfilledAt) { backfills += await queueBackfill(a, now); }
  }
  return { accounts: accounts.length, queued, backfills };
}

export async function queueBackfill(account: Account, now = new Date()): Promise<number> {
  const n = await queue(account.id, backfillJobs(dataDayOf(account, now)), 'backfill');
  await prisma.amazonAdAccount.update({ where: { id: account.id }, data: { backfilledAt: now } });
  return n;
}

export async function queueManual(account: Account, days: number, now = new Date()): Promise<number> {
  return queue(account.id, manualJobs(dataDayOf(account, now), days), 'manual');
}

// ── Worker ───────────────────────────────────────────────────────────────────

export interface WorkerResult { submitted: number; saved: number; failed: number; waiting: number; rows: number; outOfTime: boolean; storageFull?: string }

/**
 * Database size guard. On Atlas's free tier, a full database stops writes for ALL of Desk, so ad rows stop being saved
 * well before that: above AMAZON_ADS_MAX_DB_MB (default 400) of data + indexes. Raise it after moving to a bigger tier.
 */
export async function storageFull(env: Record<string, string | undefined> = process.env): Promise<string | null> {
  const limit = Number(env.AMAZON_ADS_MAX_DB_MB) || 400;
  try {
    const s = await prisma.$runCommandRaw({ dbStats: 1, scale: 1048576 }) as { dataSize?: number; indexSize?: number };
    const used = Math.round((Number(s.dataSize) || 0) + (Number(s.indexSize) || 0));
    return used >= limit ? `Amazon Ads data is paused: the database holds ${used} MB, at the ${limit} MB limit (AMAZON_ADS_MAX_DB_MB). Move Atlas to a bigger tier and raise the limit.` : null;
  } catch {
    return null; // cannot tell: carry on
  }
}

export async function runWorker(budgetMs = 50_000, fetchImpl: typeof fetch = fetch): Promise<WorkerResult> {
  const started = Date.now();
  const timeLeft = () => budgetMs - (Date.now() - started);
  const res: WorkerResult = { submitted: 0, saved: 0, failed: 0, waiting: 0, rows: 0, outOfTime: false };
  const full = await storageFull();
  if (full) {
    await prisma.amazonAdAccount.updateMany({ where: { isEnabled: true }, data: { lastSyncError: full } });
    return { ...res, storageFull: full };
  }

  const accounts = new Map((await prisma.amazonAdAccount.findMany()).map((a) => [a.id, a]));
  const tokens = new Map<string, ReturnType<typeof getAccessToken>>(); // the promise, so side-by-side calls share one sign-in
  const tokenFor = async (connectionId: string) => {
    if (!tokens.has(connectionId)) tokens.set(connectionId, getAccessToken(connectionId));
    return tokens.get(connectionId)!;
  };

  // 1) finished-or-not checks first, so data lands as soon as possible
  const pending = await prisma.amazonReportJob.findMany({ where: { status: 'PENDING' }, orderBy: { updatedAt: 'asc' }, take: 200 });
  type Status = { status?: string; url?: string; failureReason?: string };
  const ask = async (job: (typeof pending)[number]): Promise<{ data?: Status | null; error?: unknown }> => {
    const account = accounts.get(job.accountId);
    if (!account || !job.reportId) return {};
    try {
      const t = await tokenFor(account.connectionId);
      const { data } = await adsRequest<Status>(
        { host: account.apiHost, path: `/reporting/reports/${job.reportId}`, accessToken: t.accessToken, clientId: t.clientId, profileId: account.profileId },
        { fetchImpl },
      );
      return { data };
    } catch (error) { return { error }; }
  };
  // statuses are asked for side by side; files are saved one by one, since two reports can cover the same days
  let answers = new Map<string, { data?: Status | null; error?: unknown }>();
  for (const [n, job] of pending.entries()) {
    if (timeLeft() < 8_000) { res.outOfTime = true; break; }
    if (n % POLLS_AT_ONCE === 0) {
      const group = pending.slice(n, n + POLLS_AT_ONCE);
      const got = await Promise.all(group.map(ask));
      answers = new Map(group.map((j, i) => [j.id, got[i]]));
    }
    const account = accounts.get(job.accountId);
    const spec = SPEC_BY_KEY.get(job.specKey);
    if (!account || !spec || !job.reportId) { await fail(job.id, 'Account or report type no longer exists.'); res.failed++; continue; }
    try {
      const answer = answers.get(job.id);
      if (answer?.error) throw answer.error;
      const data = answer?.data;
      if (data?.status === 'COMPLETED' && data.url) {
        const rows = prepareRows(await download(data.url, fetchImpl), spec);
        const kept = await saveRows(account.id, spec, job.startDate, job.endDate, rows);
        await prisma.amazonReportJob.update({ where: { id: job.id }, data: { status: 'SAVED', rows: kept, error: null } });
        await markSynced(account.id, job.startDate);
        res.saved++; res.rows += kept;
      } else if (data?.status === 'FAILED') {
        await fail(job.id, data.failureReason ?? 'Amazon could not build the report.', account.id); res.failed++;
      } else if (Date.now() - job.createdAt.getTime() > MAX_AGE_MS) {
        await prisma.amazonReportJob.update({ where: { id: job.id }, data: { status: 'TIMEOUT', checks: { increment: 1 }, error: 'Not ready after 3 days.' } });
        res.failed++;
      } else {
        await prisma.amazonReportJob.update({ where: { id: job.id }, data: { checks: { increment: 1 } } });
        res.waiting++;
      }
    } catch (e) {
      await prisma.amazonReportJob.update({ where: { id: job.id }, data: { checks: { increment: 1 }, error: (e as Error).message.slice(0, 300) } });
      if (e instanceof AmazonApiError && ['NOT_CONNECTED', 'EXPIRED', 'NOT_CONFIGURED'].includes(e.code ?? '')) break;
    }
  }

  // 2) submit queued reports
  const queued = await prisma.amazonReportJob.findMany({ where: { status: 'QUEUED' }, orderBy: { createdAt: 'asc' }, take: 300 });
  const send = async (job: (typeof queued)[number]): Promise<'stop' | void> => {
    const account = accounts.get(job.accountId);
    const spec = SPEC_BY_KEY.get(job.specKey);
    if (!account || !spec) { await fail(job.id, 'Account or report type no longer exists.'); return; }
    try {
      const t = await tokenFor(account.connectionId);
      const reportId = await submit(account, spec, job.startDate, job.endDate, job.basicColumns, t, fetchImpl)
        .catch(async (e) => {
          if (!job.basicColumns && e instanceof AmazonApiError && e.status === 400 && isColumnError(`${e.message} ${e.detail ?? ''}`)) {
            await prisma.amazonReportJob.update({ where: { id: job.id }, data: { basicColumns: true } });
            return submit(account, spec, job.startDate, job.endDate, true, t, fetchImpl);
          }
          throw e;
        });
      await prisma.amazonReportJob.update({ where: { id: job.id }, data: { status: 'PENDING', reportId, attempts: { increment: 1 }, error: null } });
      res.submitted++;
    } catch (e) {
      const msg = (e as Error).message.slice(0, 300);
      if (e instanceof AmazonApiError && ['NOT_CONNECTED', 'EXPIRED', 'NOT_CONFIGURED'].includes(e.code ?? '')) {
        await prisma.amazonAdAccount.updateMany({ where: { isEnabled: true }, data: { lastSyncError: msg } });
        return 'stop';
      }
      if (e instanceof AmazonApiError && e.status === 429) return 'stop'; // throttled even after retries: try next run
      if (job.attempts + 1 >= MAX_ATTEMPTS) { await fail(job.id, msg, account.id); res.failed++; }
      else await prisma.amazonReportJob.update({ where: { id: job.id }, data: { attempts: { increment: 1 }, error: msg } });
    }
  };
  for (let i = 0; i < queued.length; i += SUBMITS_AT_ONCE) {
    if (timeLeft() < 5_000) { res.outOfTime = true; break; }
    const done = await Promise.all(queued.slice(i, i + SUBMITS_AT_ONCE).map(send));
    if (done.includes('stop')) break;
  }
  return res;
}

async function submit(account: Account, spec: ReportSpec, startDate: string, endDate: string, basic: boolean,
  t: { accessToken: string; clientId: string }, fetchImpl: typeof fetch): Promise<string> {
  try {
    const { data } = await adsRequest<{ reportId?: string }>({
      host: account.apiHost, path: '/reporting/reports', method: 'POST', contentType: CREATE_TYPE, accept: CREATE_TYPE,
      accessToken: t.accessToken, clientId: t.clientId, profileId: account.profileId,
      body: requestBody(spec, startDate, endDate, basic),
    }, { fetchImpl });
    if (!data?.reportId) throw new AmazonApiError('Amazon did not return a report id.', 0);
    return data.reportId;
  } catch (e) {
    // 425: the same report was already asked for; its id is in the message
    if (e instanceof AmazonApiError && e.status === 425) {
      const id = duplicateReportId({ detail: e.detail ?? e.message });
      if (id) return id;
    }
    throw e;
  }
}

async function download(url: string, fetchImpl: typeof fetch): Promise<unknown> {
  const r = await fetchImpl(url); // a pre-signed link: no Amazon headers
  if (!r.ok) throw new AmazonApiError(`Could not download the report (${r.status}).`, r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  const text = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf).toString('utf8') : buf.toString('utf8');
  return JSON.parse(text);
}

async function fail(jobId: string, error: string, accountId?: string) {
  await prisma.amazonReportJob.update({ where: { id: jobId }, data: { status: 'FAILED', error: error.slice(0, 300) } });
  if (accountId) await prisma.amazonAdAccount.update({ where: { id: accountId }, data: { lastSyncError: error.slice(0, 300) } }).catch(() => {});
}

async function markSynced(accountId: string, from: string) {
  const a = await prisma.amazonAdAccount.findUnique({ where: { id: accountId }, select: { syncedFrom: true } });
  await prisma.amazonAdAccount.update({
    where: { id: accountId },
    data: { lastSyncedAt: new Date(), lastSyncError: null, syncedFrom: !a?.syncedFrom || from < a.syncedFrom ? from : a.syncedFrom },
  });
}

/** The first day held day by day for all but campaigns: older weeks are kept as weekly totals. */
export function rollUpLine(today: string): string {
  return weekStart(addDays(today, -DAILY_DAYS));
}

const toData = (accountId: string, period: 'D' | 'W', r: AdsRow) => ({ accountId, period, ...r });

/**
 * Replaces the stored days a report covers with its rows. Rows for weeks that are already kept as weekly totals are
 * left out (so a later re-pull never counts a week twice); the roll-up adds new old days in itself.
 */
export async function saveRows(accountId: string, spec: ReportSpec, startDate: string, endDate: string, rows: AdsRow[], today = new Date().toISOString().slice(0, 10)): Promise<number> {
  let keep = rows;
  if (spec.level !== 'CAMPAIGN' && startDate < rollUpLine(today)) {
    const weekly = await prisma.amazonAdsDaily.findMany({
      where: { accountId, adType: spec.adType, level: spec.level, period: 'W', date: { gte: weekStart(startDate), lte: endDate } },
      select: { date: true }, distinct: ['date'],
    });
    const rolled = new Set(weekly.map((w) => w.date));
    keep = rows.filter((r) => !rolled.has(weekStart(r.date)));
  }
  await prisma.amazonAdsDaily.deleteMany({ where: { accountId, adType: spec.adType, level: spec.level, period: 'D', date: { gte: startDate, lte: endDate } } });
  for (let i = 0; i < keep.length; i += 1000) {
    await prisma.amazonAdsDaily.createMany({ data: keep.slice(i, i + 1000).map((r) => toData(accountId, 'D', r)) });
  }
  return keep.length;
}

// ── Housekeeping ──────────────────────────────────────────────────────────────

export interface HousekeepResult { weeksRolled: number; rowsBefore: number; rowsAfter: number; deletedOld: number; jobsDeleted: number }

export async function housekeep(now = new Date(), budgetMs = 40_000): Promise<HousekeepResult> {
  const started = Date.now();
  const today = now.toISOString().slice(0, 10);
  const line = rollUpLine(today);
  const out: HousekeepResult = { weeksRolled: 0, rowsBefore: 0, rowsAfter: 0, deletedOld: 0, jobsDeleted: 0 };

  out.deletedOld = (await prisma.amazonAdsDaily.deleteMany({ where: { date: { lt: addDays(today, -KEEP_DAYS) } } })).count;
  out.jobsDeleted = (await prisma.amazonReportJob.deleteMany({ where: { updatedAt: { lt: new Date(now.getTime() - 30 * 86_400_000) } } })).count;

  // one account / ad type / level / week at a time, oldest first, until the time runs out
  for (;;) {
    if (Date.now() - started > budgetMs) break;
    const oldest = await prisma.amazonAdsDaily.findFirst({
      where: { period: 'D', level: { not: 'CAMPAIGN' }, date: { lt: line } },
      orderBy: { date: 'asc' }, select: { accountId: true, adType: true, level: true, date: true },
    });
    if (!oldest) break;
    const week = weekStart(oldest.date);
    const weekEnd = addDays(week, 6);
    const where = { accountId: oldest.accountId, adType: oldest.adType, level: oldest.level, date: { gte: week, lte: weekEnd } };
    const rows = await prisma.amazonAdsDaily.findMany({ where });
    const rolled = rollUpWeekly(rows.map(({ id: _id, accountId: _a, period: _p, ...r }) => r as AdsRow));
    await prisma.amazonAdsDaily.deleteMany({ where });
    for (let i = 0; i < rolled.length; i += 1000) {
      await prisma.amazonAdsDaily.createMany({ data: rolled.slice(i, i + 1000).map((r) => toData(oldest.accountId, 'W', r)) });
    }
    out.weeksRolled++; out.rowsBefore += rows.length; out.rowsAfter += rolled.length;
  }
  return out;
}
