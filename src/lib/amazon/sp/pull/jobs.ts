import type { AmazonSellerConnection, AmazonSpJob } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { AmazonApiError } from '../../api';
import { addDays, todayIn } from '../../rows';
import { isSpKind, type SpKind } from '../config';
import { getSellerAccessToken } from '../connection';
import { createReport, downloadDocument, getReport, listReports } from './api';
import {
  fileShape, localDayHour, parseFbaReturns, parseFbaStock, parseLedger, parseListings, parseMfnReturns, parseOrders, parseReimbursements, parseSalesTraffic, parseSettlement, parseTsv,
  parseVendorInventory, parseVendorSales, parseVendorTraffic, type DailyRow, type ReturnRow, type StockRow,
} from './parse';
import { KEEP_DAYS, KEEP_STOCK_DAYS, planJobs, reportRequest, SETTLEMENT_REPORT_TYPE, SP_SPEC_BY_KEY, timezoneFor, type JobPlan, type SpSpec } from './specs';

// Amazon builds reports in the background (a minute to an hour), so the work is split, like the Ads pulls:
//   queueDaily  - once a day per account: decide which reports are needed and save them as QUEUED jobs (no Amazon calls)
//   runSpWorker - every half hour: ask for queued reports, check the ones Amazon is building, download and save finished ones
//   tidy        - delete what is older than 13 months (stock: 4 months) and old job rows

const MAX_ATTEMPTS = 3;
const MAX_AGE_MS = 3 * 86_400_000;
const DAILY_FROM_HOUR = 6;

type Conn = Pick<AmazonSellerConnection, 'id' | 'country' | 'accountType' | 'dataQueuedDay' | 'dataBackfilledAt'>;
const kindOf = (c: Pick<AmazonSellerConnection, 'accountType'>): SpKind => (isSpKind(c.accountType) ? c.accountType : 'seller');

// ── Queue ─────────────────────────────────────────────────────────────────────

async function queue(connectionId: string, plans: JobPlan[], purpose: string): Promise<number> {
  let n = 0;
  for (const p of plans) {
    const same = await prisma.amazonSpJob.findFirst({ where: { connectionId, specKey: p.specKey, startDate: p.startDate, endDate: p.endDate, status: { in: ['QUEUED', 'PENDING'] } }, select: { id: true } });
    if (same) continue;
    await prisma.amazonSpJob.create({ data: { connectionId, ...p, purpose } });
    n++;
  }
  return n;
}

/** Once per store day per account. The first time, a month of history is asked for instead of the last three days. */
export async function queueDaily(now = new Date()): Promise<{ accounts: number; queued: number; backfills: number }> {
  const conns = await prisma.amazonSellerConnection.findMany();
  let queued = 0, backfills = 0;
  for (const c of conns) {
    const today = todayIn(timezoneFor(c.country), now);
    if (c.dataQueuedDay === today) continue;
    const first = !c.dataBackfilledAt;
    // yesterday's numbers are not ready just after midnight: the morning pull waits until 6 am on the store's clock
    if (!first && localDayHour(now, timezoneFor(c.country)).hour < DAILY_FROM_HOUR) continue;
    queued += await queue(c.id, planJobs(kindOf(c), addDays(today, -1), first ? 'backfill' : 'daily'), first ? 'backfill' : 'daily');
    if (first) backfills++;
    await prisma.amazonSellerConnection.update({ where: { id: c.id }, data: { dataQueuedDay: today, ...(first ? { dataBackfilledAt: now } : {}) } });
  }
  return { accounts: conns.length, queued, backfills };
}

/** "Pull now" from the admin screen: today's reports again, whatever was already asked for. */
export async function queueManual(c: Conn, now = new Date()): Promise<number> {
  const today = todayIn(timezoneFor(c.country), now);
  return queue(c.id, planJobs(kindOf(c), addDays(today, -1), c.dataBackfilledAt ? 'daily' : 'backfill'), 'manual')
    .finally(() => prisma.amazonSellerConnection.update({ where: { id: c.id }, data: { dataQueuedDay: today, dataBackfilledAt: c.dataBackfilledAt ?? now } }));
}

// ── Storage guard ─────────────────────────────────────────────────────────────

/** A full database stops writes for ALL of Desk, so pulls stop well before that (same limit as the Ads pulls). */
export async function storageFull(env: Record<string, string | undefined> = process.env): Promise<string | null> {
  const limit = Number(env.AMAZON_ADS_MAX_DB_MB) || 400;
  try {
    const s = await prisma.$runCommandRaw({ dbStats: 1, scale: 1048576 }) as { dataSize?: number; indexSize?: number };
    const used = Math.round((Number(s.dataSize) || 0) + (Number(s.indexSize) || 0));
    return used >= limit ? `Amazon data pulls are paused: the database holds ${used} MB, at the ${limit} MB limit (AMAZON_ADS_MAX_DB_MB). Move Atlas to a bigger tier and raise the limit.` : null;
  } catch {
    return null;
  }
}

// ── Worker ────────────────────────────────────────────────────────────────────

export interface SpWorkerResult { submitted: number; saved: number; failed: number; waiting: number; throttled: number; rows: number; outOfTime: boolean; storageFull?: string }

export async function runSpWorker(budgetMs = 240_000, fetchImpl: typeof fetch = fetch, now = new Date()): Promise<SpWorkerResult> {
  const started = Date.now();
  const timeLeft = () => budgetMs - (Date.now() - started);
  const res: SpWorkerResult = { submitted: 0, saved: 0, failed: 0, waiting: 0, throttled: 0, rows: 0, outOfTime: false };
  const full = await storageFull();
  if (full) { await prisma.amazonSellerConnection.updateMany({ where: {}, data: { dataError: full } }); return { ...res, storageFull: full }; }

  const conns = new Map((await prisma.amazonSellerConnection.findMany()).map((c) => [c.id, c]));
  type Token = Awaited<ReturnType<typeof getSellerAccessToken>>;
  const tokens = new Map<string, Promise<Token>>();
  const tokenFor = (id: string) => { if (!tokens.has(id)) tokens.set(id, getSellerAccessToken(id, new Date(), fetchImpl)); return tokens.get(id)!; };
  const skip = new Set<string>(); // accounts Amazon is throttling, or whose login no longer works: leave them for the next run
  const noCreate = new Set<string>(); // accounts that may not ask for more reports in this run; finished ones are still fetched

  /** true = carry on with this account; false = stop using it in this run. */
  const trouble = async (job: AmazonSpJob, e: unknown, creating = false): Promise<void> => {
    const msg = (e as Error).message.slice(0, 300);
    if (e instanceof AmazonApiError && e.status === 429) {
      res.throttled++;
      console.warn('amazon-sp throttled', JSON.stringify({ report: job.specKey, creating, code: e.code ?? null, detail: e.message }));
      if (!creating) { skip.add(job.connectionId); return; }
      // Amazon allows only a few new reports at a time per account: the rest wait for the next run, and it is not a failure
      noCreate.add(job.connectionId);
      await prisma.amazonSpJob.update({ where: { id: job.id }, data: { error: 'Amazon asked us to slow down. Trying again on the next run.' } }).catch(() => {});
      return;
    }
    if (e instanceof AmazonApiError && ['NOT_CONNECTED', 'NOT_CONFIGURED'].includes(e.code ?? '')) { skip.add(job.connectionId); return; }
    if (e instanceof AmazonApiError && (e.status === 400 && /invalid_grant|expired|withdrawn/i.test(msg) || e.status === 401)) {
      skip.add(job.connectionId);
      await prisma.amazonSellerConnection.update({ where: { id: job.connectionId }, data: { dataError: msg } }).catch(() => {});
      return;
    }
    if (job.attempts + 1 >= MAX_ATTEMPTS) { await fail(job, msg); res.failed++; }
    else await prisma.amazonSpJob.update({ where: { id: job.id }, data: { attempts: { increment: 1 }, error: msg } });
  };

  // 1) reports Amazon is building: save the finished ones first, so data lands as soon as possible
  const pending = await prisma.amazonSpJob.findMany({ where: { status: 'PENDING' }, orderBy: { updatedAt: 'asc' }, take: 300 });
  for (const job of pending) {
    if (timeLeft() < 20_000) { res.outOfTime = true; break; }
    if (skip.has(job.connectionId)) continue;
    const conn = conns.get(job.connectionId);
    const spec = SP_SPEC_BY_KEY.get(job.specKey);
    if (!conn || !spec || !job.reportId) { await fail(job, 'The account or report type no longer exists.'); res.failed++; continue; }
    try {
      const t = await tokenFor(conn.id);
      const call = { endpoint: t.endpoint, accessToken: t.accessToken };
      const status = await getReport(call, job.reportId, fetchImpl);
      if (status.processingStatus === 'DONE' && status.reportDocumentId) {
        const file = await downloadDocument(call, status.reportDocumentId, fetchImpl);
        const kept = await save(conn, spec, job, file);
        console.log('amazon-sp saved', JSON.stringify({ report: spec.key, store: conn.country, from: job.startDate, to: job.endDate, rows: kept, bytes: file.length, shape: fileShape(file, spec.format) }));
        await prisma.amazonSpJob.update({ where: { id: job.id }, data: { status: 'SAVED', rows: kept, error: null } });
        await prisma.amazonSellerConnection.update({ where: { id: conn.id }, data: { dataSyncedAt: new Date(), dataError: null } });
        res.saved++; res.rows += kept;
      } else if (status.processingStatus === 'CANCELLED') {
        // Amazon's way of saying "nothing to report for these days"
        await prisma.amazonSpJob.update({ where: { id: job.id }, data: { status: 'SAVED', rows: 0, error: null } });
        res.saved++;
      } else if (status.processingStatus === 'FATAL') {
        const today = now.toISOString().slice(0, 10);
        if (spec.kind === 'vendor' && job.endDate > addDays(today, -8) && addDays(job.endDate, -2) >= job.startDate) {
          // the newest days are usually the reason: ask again without the last two (at most three times, by the dates)
          await prisma.amazonSpJob.update({ where: { id: job.id }, data: { status: 'QUEUED', endDate: addDays(job.endDate, -2), reportId: null, error: 'Amazon could not build it for the newest days; trying again without them.' } });
        } else if (((spec.kind === 'vendor' && spec.options) || spec.altReportType) && !job.alt) {
          await prisma.amazonSpJob.update({ where: { id: job.id }, data: { status: 'QUEUED', alt: true, reportId: null, error: 'Amazon could not build it; trying the other form of this report.' } });
        } else { await fail(job, 'Amazon could not build this report (FATAL). The account may not have this kind of data.'); res.failed++; }
      } else if (now.getTime() - job.createdAt.getTime() > MAX_AGE_MS) {
        await prisma.amazonSpJob.update({ where: { id: job.id }, data: { status: 'TIMEOUT', error: 'Not ready after 3 days.' } }); res.failed++;
      } else {
        await prisma.amazonSpJob.update({ where: { id: job.id }, data: { checks: { increment: 1 } } }); res.waiting++;
      }
    } catch (e) { await trouble(job, e); }
  }

  // 2) ask Amazon for the queued reports (about 15 at once per account, then one a minute: a 429 waits for the next run)
  // The one-a-day reports go first, then sales by product from the newest day back, so a slow history never holds up today.
  const queued = await prisma.amazonSpJob.findMany({ where: { status: 'QUEUED' }, orderBy: { createdAt: 'asc' }, take: 1000 });
  const last = (j: AmazonSpJob) => (j.specKey === 'sales_traffic' ? 1 : 0);
  queued.sort((a, b) => last(a) - last(b) || (last(a) ? b.startDate.localeCompare(a.startDate) : a.createdAt.getTime() - b.createdAt.getTime()));
  for (const job of queued) {
    if (timeLeft() < 10_000) { res.outOfTime = true; break; }
    if (skip.has(job.connectionId)) continue;
    const conn = conns.get(job.connectionId);
    const spec = SP_SPEC_BY_KEY.get(job.specKey);
    if (!conn || !spec) { await fail(job, 'The account or report type no longer exists.'); res.failed++; continue; }
    const creating = spec.key !== 'settlement_scan';
    if (creating && noCreate.has(job.connectionId)) continue;
    try {
      const t = await tokenFor(conn.id);
      const call = { endpoint: t.endpoint, accessToken: t.accessToken };
      if (spec.key === 'settlement_scan') {
        const oldest = addDays(now.toISOString().slice(0, 10), -88);
        const found = await scanSettlements(conn.id, call, job.startDate < oldest ? oldest : job.startDate, fetchImpl);
        await prisma.amazonSpJob.update({ where: { id: job.id }, data: { status: 'SAVED', rows: found, error: null, attempts: { increment: 1 } } });
        res.saved++;
        continue;
      }
      const made = await createReport(call, reportRequest(spec, t.marketplaceId, job.startDate, job.endDate, job.alt, now), fetchImpl);
      if (!made?.reportId) throw new AmazonApiError('Amazon did not return a report id.', 0);
      await prisma.amazonSpJob.update({ where: { id: job.id }, data: { status: 'PENDING', reportId: made.reportId, attempts: { increment: 1 }, error: null } });
      res.submitted++;
    } catch (e) { await trouble(job, e, creating); }
  }
  return res;
}

async function fail(job: Pick<AmazonSpJob, 'id' | 'connectionId' | 'specKey'>, error: string) {
  await prisma.amazonSpJob.update({ where: { id: job.id }, data: { status: 'FAILED', error: error.slice(0, 300) } });
  await prisma.amazonSellerConnection.update({ where: { id: job.connectionId }, data: { dataError: `${job.specKey}: ${error}`.slice(0, 300) } }).catch(() => {});
}

/** Amazon makes payout statements by itself: find the ones not saved yet and line them up for download. */
async function scanSettlements(connectionId: string, call: { endpoint: string; accessToken: string }, since: string, fetchImpl: typeof fetch): Promise<number> {
  const reports = await listReports(call, SETTLEMENT_REPORT_TYPE, `${since}T00:00:00Z`, fetchImpl);
  let n = 0;
  for (const r of reports) {
    if (!r.reportId) continue;
    const known = await prisma.amazonSpSettlement.findFirst({ where: { connectionId, reportId: r.reportId }, select: { id: true } })
      ?? await prisma.amazonSpJob.findFirst({ where: { connectionId, specKey: 'settlement', reportId: r.reportId, status: { in: ['PENDING', 'SAVED'] } }, select: { id: true } });
    if (known) continue;
    await prisma.amazonSpJob.create({ data: { connectionId, specKey: 'settlement', status: 'PENDING', reportId: r.reportId, purpose: 'daily', startDate: (r.dataStartTime ?? since).slice(0, 10), endDate: (r.dataEndTime ?? since).slice(0, 10) } });
    n++;
  }
  return n;
}

// ── Saving ────────────────────────────────────────────────────────────────────

async function insert<T>(rows: T[], write: (chunk: T[]) => Promise<unknown>): Promise<number> {
  for (let i = 0; i < rows.length; i += 1000) await write(rows.slice(i, i + 1000));
  return rows.length;
}

/** Replaces what is stored for the days (or the snapshot, or the payout) a report covers with its rows. */
export async function save(conn: Pick<AmazonSellerConnection, 'id' | 'country'>, spec: SpSpec, job: Pick<AmazonSpJob, 'startDate' | 'endDate' | 'reportId'>, file: string): Promise<number> {
  const a = conn.id;
  const range = { gte: job.startDate, lte: job.endDate };
  const daily = async (kind: DailyRow['kind'], rows: DailyRow[]) => {
    await prisma.amazonSpDaily.deleteMany({ where: { connectionId: a, kind, date: range } });
    return insert(rows.filter((r) => r.date >= job.startDate && r.date <= job.endDate), (c) => prisma.amazonSpDaily.createMany({ data: c.map((r) => ({ connectionId: a, ...r })) }));
  };
  const stock = async (kind: StockRow['kind'], rows: StockRow[]) => {
    await prisma.amazonSpStock.deleteMany({ where: { connectionId: a, kind, date: range } });
    return insert(rows, (c) => prisma.amazonSpStock.createMany({ data: c.map((r) => ({ connectionId: a, ...r })) }));
  };
  const returns = async (channel: ReturnRow['channel'], rows: ReturnRow[]) => {
    await prisma.amazonSpReturn.deleteMany({ where: { connectionId: a, channel, date: range } });
    return insert(rows.filter((r) => r.date >= job.startDate && r.date <= job.endDate), (c) => prisma.amazonSpReturn.createMany({ data: c.map((r) => ({ connectionId: a, ...r })) }));
  };

  switch (spec.key) {
    case 'sales_days': {
      // one report for the whole month: only the day totals are kept (its by-product part is summed over the month)
      const rows = parseSalesTraffic(JSON.parse(file), job.startDate).filter((r) => r.asin === '*' && r.date >= job.startDate && r.date <= job.endDate);
      if (!rows.length) return 0;
      await prisma.amazonSpDaily.deleteMany({ where: { connectionId: a, kind: 'ST', asin: '*', date: { in: rows.map((r) => r.date) } } });
      return insert(rows, (c) => prisma.amazonSpDaily.createMany({ data: c.map((r) => ({ connectionId: a, ...r })) }));
    }
    case 'sales_traffic': return daily('ST', parseSalesTraffic(JSON.parse(file), job.startDate).map((r) => ({ ...r, date: job.startDate })));
    case 'vendor_sales': return daily('VS', parseVendorSales(JSON.parse(file)));
    case 'vendor_traffic': return daily('VT', parseVendorTraffic(JSON.parse(file)));
    case 'vendor_inventory': return stock('V', parseVendorInventory(JSON.parse(file)));
    case 'fba_stock': return stock('F', parseFbaStock(parseTsv(file), job.endDate));
    case 'fba_returns': return returns('FBA', parseFbaReturns(parseTsv(file)));
    case 'mfn_returns': return returns('MFN', parseMfnReturns(parseTsv(file)));
    case 'reimbursements': {
      const rows = parseReimbursements(parseTsv(file)).filter((r) => r.date >= job.startDate && r.date <= job.endDate);
      await prisma.amazonSpReimbursement.deleteMany({ where: { connectionId: a, date: range } });
      return insert(rows, (c) => prisma.amazonSpReimbursement.createMany({ data: c.map((r) => ({ connectionId: a, ...r })) }));
    }
    case 'stock_ledger': {
      const month = job.startDate.slice(0, 7);
      const rows = parseLedger(parseTsv(file), month);
      await prisma.amazonSpLedger.deleteMany({ where: { connectionId: a, month } });
      return insert(rows, (c) => prisma.amazonSpLedger.createMany({ data: c.map((r) => ({ connectionId: a, ...r })) }));
    }
    case 'listings': {
      const rows = parseListings(parseTsv(file));
      if (!rows.length) return 0; // an empty file never wipes the catalogue
      await prisma.amazonSpProduct.deleteMany({ where: { connectionId: a } });
      return insert(rows, (c) => prisma.amazonSpProduct.createMany({ data: c.map((r) => ({ connectionId: a, ...r })) }));
    }
    case 'orders': {
      // the report lists orders changed in the window, so each order is replaced whole
      const rows = parseOrders(parseTsv(file), timezoneFor(conn.country));
      const ids = [...new Set(rows.map((r) => r.orderId))];
      for (let i = 0; i < ids.length; i += 500) await prisma.amazonSpOrderLine.deleteMany({ where: { connectionId: a, orderId: { in: ids.slice(i, i + 500) } } });
      return insert(rows, (c) => prisma.amazonSpOrderLine.createMany({ data: c.map((r) => ({ connectionId: a, ...r })) }));
    }
    case 'settlement': {
      const { head, lines } = parseSettlement(parseTsv(file));
      if (!head) return 0;
      await prisma.amazonSpSettlementLine.deleteMany({ where: { connectionId: a, settlementId: head.settlementId } });
      await prisma.amazonSpSettlement.deleteMany({ where: { connectionId: a, settlementId: head.settlementId } });
      await prisma.amazonSpSettlement.create({ data: { connectionId: a, reportId: job.reportId, ...head } });
      return insert(lines, (c) => prisma.amazonSpSettlementLine.createMany({ data: c.map((r) => ({ connectionId: a, settlementId: head.settlementId, ...r })) }));
    }
    default: return 0;
  }
}

// ── Housekeeping and status ───────────────────────────────────────────────────

export async function tidy(now = new Date()): Promise<{ deleted: number }> {
  const today = now.toISOString().slice(0, 10);
  const old = { lt: addDays(today, -KEEP_DAYS) };
  const counts = await Promise.all([
    prisma.amazonSpDaily.deleteMany({ where: { date: old } }),
    prisma.amazonSpOrderLine.deleteMany({ where: { date: old } }),
    prisma.amazonSpReturn.deleteMany({ where: { date: old } }),
    prisma.amazonSpSettlementLine.deleteMany({ where: { date: old } }),
    prisma.amazonSpStock.deleteMany({ where: { date: { lt: addDays(today, -KEEP_STOCK_DAYS) } } }),
    prisma.amazonSpReimbursement.deleteMany({ where: { date: old } }),
    prisma.amazonSpLedger.deleteMany({ where: { month: { lt: old.lt.slice(0, 7) } } }),
    prisma.amazonSpJob.deleteMany({ where: { updatedAt: { lt: new Date(now.getTime() - 30 * 86_400_000) } } }),
  ]);
  return { deleted: counts.reduce((s, c) => s + c.count, 0) };
}

export interface PullStatus { waiting: number; failed: number; saved: number; lastFailure: string | null }

/** Per account: reports still to come, and what failed or was saved in the last two days. */
export async function pullStatus(now = new Date()): Promise<Map<string, PullStatus>> {
  const jobs = await prisma.amazonSpJob.findMany({
    where: { OR: [{ status: { in: ['QUEUED', 'PENDING'] } }, { updatedAt: { gte: new Date(now.getTime() - 2 * 86_400_000) } }] },
    select: { connectionId: true, status: true, specKey: true, error: true }, take: 5000,
  });
  const out = new Map<string, PullStatus>();
  for (const j of jobs) {
    const s = out.get(j.connectionId) ?? { waiting: 0, failed: 0, saved: 0, lastFailure: null };
    if (j.status === 'QUEUED' || j.status === 'PENDING') s.waiting++;
    else if (j.status === 'SAVED') s.saved++;
    else { s.failed++; s.lastFailure = `${j.specKey}: ${j.error ?? 'failed'}`; }
    out.set(j.connectionId, s);
  }
  return out;
}
