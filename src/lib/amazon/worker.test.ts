import { describe, it, expect, vi, beforeEach } from 'vitest';
import { gzipSync } from 'zlib';

// A tiny in-memory stand-in for the three collections the worker touches.
type Row = Record<string, unknown> & { id: string };
const db = { accounts: [] as Row[], jobs: [] as Row[], ads: [] as Row[] };
let seq = 0;
let dbSizeMb = 100;
const match = (r: Row, where: Record<string, unknown> = {}): boolean => Object.entries(where).every(([k, v]) => {
  const x = r[k];
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    if ('in' in o) return (o.in as unknown[]).includes(x);
    if ('not' in o) return x !== o.not;
    return (o.gte === undefined || String(x) >= String(o.gte)) && (o.lte === undefined || String(x) <= String(o.lte)) && (o.lt === undefined || String(x) < String(o.lt));
  }
  return x === v;
});
const apply = (r: Row, data: Record<string, unknown>) => {
  for (const [k, v] of Object.entries(data)) r[k] = v && typeof v === 'object' && 'increment' in (v as object) ? Number(r[k] ?? 0) + (v as { increment: number }).increment : v;
  r.updatedAt = new Date(); return r;
};
const coll = (list: () => Row[], set: (l: Row[]) => void) => ({
  findMany: async ({ where }: { where?: Record<string, unknown> } = {}) => list().filter((r) => match(r, where)),
  findFirst: async ({ where }: { where?: Record<string, unknown> } = {}) => list().find((r) => match(r, where)) ?? null,
  findUnique: async ({ where }: { where: { id: string } }) => list().find((r) => r.id === where.id) ?? null,
  create: async ({ data }: { data: Record<string, unknown> }) => { const r = { id: `r${++seq}`, status: 'QUEUED', attempts: 0, checks: 0, basicColumns: false, createdAt: new Date(seq), updatedAt: new Date(), ...data }; list().push(r); return r; },
  createMany: async ({ data }: { data: Record<string, unknown>[] }) => { data.forEach((d) => list().push({ id: `r${++seq}`, ...d })); return { count: data.length }; },
  update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => apply(list().find((r) => r.id === where.id)!, data),
  updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => { const m = list().filter((r) => match(r, where)); m.forEach((r) => apply(r, data)); return { count: m.length }; },
  deleteMany: async ({ where }: { where: Record<string, unknown> }) => { const before = list().length; set(list().filter((r) => !match(r, where))); return { count: before - list().length }; },
});
vi.mock('@/lib/prisma', () => ({
  prisma: {
    amazonAdAccount: coll(() => db.accounts, (l) => { db.accounts = l; }),
    amazonReportJob: coll(() => db.jobs, (l) => { db.jobs = l; }),
    amazonAdsDaily: coll(() => db.ads, (l) => { db.ads = l; }),
    $runCommandRaw: async () => ({ dataSize: dbSizeMb, indexSize: 0 }),
  },
}));
vi.mock('./connection', () => ({ getAccessToken: async () => ({ accessToken: 'tok', clientId: 'cid' }) }));

const { runWorker, queueBackfill } = await import('./reportJobs');

const REPORT_ID = '0b3a2f43-1c2d-4e5f-8a9b-1234567890ab';

beforeEach(() => {
  db.accounts = [{ id: 'acc1', profileId: '555', apiHost: 'https://advertising-api-eu.amazon.com', connectionId: 'default', timezone: 'Asia/Kolkata', isEnabled: true, syncedFrom: null }];
  db.jobs = []; db.ads = []; dbSizeMb = 100;
});

describe('report worker', () => {
  it('submits, falls back to tested columns, reuses a duplicate id, then downloads, trims and saves', async () => {
    db.jobs.push(
      { id: 'j1', accountId: 'acc1', specKey: 'sp_searchterms', startDate: '2026-12-13', endDate: '2026-12-13', status: 'QUEUED', attempts: 0, checks: 0, basicColumns: false, createdAt: new Date(1) },
      { id: 'j2', accountId: 'acc1', specKey: 'sb_campaigns', startDate: '2026-12-13', endDate: '2026-12-13', status: 'QUEUED', attempts: 0, checks: 0, basicColumns: false, createdAt: new Date(2) },
    );
    const bodies: unknown[] = [];
    const amazon = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith('/reporting/reports') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        bodies.push(body);
        const cols: string[] = body.configuration.columns;
        if (cols.includes('keywordId')) return new Response(JSON.stringify({ code: '400', detail: 'configuration.columns contains an invalid value: keywordId' }), { status: 400 });
        if (body.configuration.reportTypeId === 'sbCampaigns') return new Response(JSON.stringify({ code: '425', detail: `The Request is a duplicate of : ${REPORT_ID}` }), { status: 425 });
        return new Response(JSON.stringify({ reportId: 'rep-1', status: 'PENDING' }), { status: 200 });
      }
      if (u.includes('/reporting/reports/')) return new Response(JSON.stringify({ status: 'COMPLETED', url: 'https://s3.example/file.json.gz' }), { status: 200 });
      if (u.startsWith('https://s3.example')) {
        return new Response(gzipSync(JSON.stringify([
          { date: '2026-12-13', searchTerm: 'kids shoes', campaignName: 'C', adGroupName: 'G', keyword: 'shoes', matchType: 'BROAD', impressions: 50, clicks: 2, cost: 3, purchases14d: 1, sales14d: 20, unitsSoldClicks14d: 1 },
          { date: '2026-12-13', searchTerm: 'only seen', impressions: 90, clicks: 0, cost: 0 },
        ])), { status: 200 });
      }
      throw new Error(`unexpected ${u}`);
    });
    const f = amazon as unknown as typeof fetch;

    const first = await runWorker(30_000, f);
    expect(first.submitted).toBe(2);
    const j1 = db.jobs.find((j) => j.id === 'j1')!;
    expect(j1).toMatchObject({ status: 'PENDING', reportId: 'rep-1', basicColumns: true });
    expect(db.jobs.find((j) => j.id === 'j2')).toMatchObject({ status: 'PENDING', reportId: REPORT_ID });
    // every call carried the profile scope
    for (const [, init] of amazon.mock.calls.filter(([u]) => String(u).includes('advertising-api'))) {
      expect((init?.headers as Record<string, string>)['Amazon-Advertising-API-Scope']).toBe('555');
    }

    // SB campaigns: give it an empty file this time
    const second = await runWorker(30_000, f);
    expect(second.saved).toBe(2);
    expect(j1.status).toBe('SAVED');
    expect(j1.rows).toBe(1); // "only seen" trimmed
    const st = db.ads.filter((r) => r.level === 'SEARCH_TERM');
    expect(st).toHaveLength(1);
    expect(st[0]).toMatchObject({ accountId: 'acc1', period: 'D', searchTerm: 'kids shoes', clicks: 2, sales: 20, orders: 1 });
    expect(db.accounts[0]).toMatchObject({ syncedFrom: '2026-12-13', lastSyncError: null });

    // saving the same day again replaces, never doubles
    j1.status = 'PENDING';
    await runWorker(30_000, f);
    expect(db.ads.filter((r) => r.level === 'SEARCH_TERM')).toHaveLength(1);
  });

  it('records a FAILED report on the account', async () => {
    db.jobs.push({ id: 'j9', accountId: 'acc1', specKey: 'sp_campaigns', startDate: '2026-12-01', endDate: '2026-12-13', status: 'PENDING', reportId: 'x', attempts: 1, checks: 0, createdAt: new Date() });
    const f = (async () => new Response(JSON.stringify({ status: 'FAILED', failureReason: 'Internal error' }), { status: 200 })) as unknown as typeof fetch;
    const r = await runWorker(30_000, f);
    expect(r.failed).toBe(1);
    expect(db.jobs[0].status).toBe('FAILED');
    expect(db.accounts[0].lastSyncError).toBe('Internal error');
  });

  it('keeps waiting however often it is checked, and gives up only after 3 days', async () => {
    const job = (id: string, createdAt: Date) => ({ id, accountId: 'acc1', specKey: 'sp_campaigns', startDate: '2026-12-01', endDate: '2026-12-13', status: 'PENDING', reportId: id, attempts: 1, checks: 40, createdAt });
    const fresh = Array.from({ length: 11 }, (_, i) => job(`f${i}`, new Date()));
    db.jobs.push(...fresh, job('old', new Date(Date.now() - 4 * 86_400_000)));
    const f = vi.fn(async () => new Response(JSON.stringify({ status: 'PENDING' }), { status: 200 }));
    const r = await runWorker(50_000, f as unknown as typeof fetch);
    expect(r.waiting).toBe(11);
    expect(f).toHaveBeenCalledTimes(12);
    expect(db.jobs.find((j) => j.id === 'old')!.status).toBe('TIMEOUT');
    expect(db.jobs.filter((j) => j.id.startsWith('f')).every((j) => j.status === 'PENDING' && j.checks === 41)).toBe(true);
  });

  it('stops saving when the database nears the free-tier limit', async () => {
    dbSizeMb = 410;
    db.jobs.push({ id: 'j5', accountId: 'acc1', specKey: 'sp_campaigns', startDate: '2026-12-13', endDate: '2026-12-13', status: 'QUEUED', attempts: 0, checks: 0, createdAt: new Date() });
    const f = vi.fn() as unknown as typeof fetch;
    const r = await runWorker(30_000, f);
    expect(r.storageFull).toMatch(/410 MB/);
    expect(f).not.toHaveBeenCalled();
    expect(db.jobs[0].status).toBe('QUEUED');
    expect(String(db.accounts[0].lastSyncError)).toMatch(/paused/);
  });

  it('queues the first-connect history once', async () => {
    const n = await queueBackfill(db.accounts[0] as never, new Date('2026-12-14T02:30:00Z'));
    expect(n).toBeGreaterThan(13);
    expect(await queueBackfill(db.accounts[0] as never, new Date('2026-12-14T02:30:00Z'))).toBe(0); // same jobs still queued
    expect(db.accounts[0].backfilledAt).toBeInstanceOf(Date);
  });
});
