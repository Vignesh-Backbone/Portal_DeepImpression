import { describe, it, expect, vi, beforeEach } from 'vitest';

type Row = Record<string, unknown> & { id: string };
const db = { changes: [] as Row[], approvers: [] as Row[], settings: null as Row | null, account: {} as Row };
let seq = 0;
const match = (r: Row, w: Record<string, unknown>) => Object.entries(w).every(([k, v]) => r[k] === v);

vi.mock('@/lib/prisma', () => ({
  prisma: {
    amazonChangeLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => { const r = { id: `ch${++seq}`, status: 'PREVIEW', appliedAt: null, undoneAt: null, error: null, createdAt: new Date(), ...data } as Row; db.changes.push(r); return r; },
      findUnique: async ({ where }: { where: { id: string } }) => db.changes.find((c) => c.id === where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => Object.assign(db.changes.find((c) => c.id === where.id)!, data),
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => { const m = db.changes.filter((c) => match(c, where)); m.forEach((c) => Object.assign(c, data)); return { count: m.length }; },
    },
    amazonApprover: { findUnique: async ({ where }: { where: { clientId_userId: { clientId: string; userId: string } } }) => db.approvers.find((a) => match(a, where.clientId_userId)) ?? null },
    amazonAdsSettings: { findUnique: async () => db.settings },
    amazonAdAccount: { update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(db.account, data) },
  },
}));
vi.mock('@/lib/audit', () => ({ createAuditLog: async () => {} }));
vi.mock('../connection', () => ({ getAccessToken: async () => ({ accessToken: 'tok', clientId: 'cid' }) }));
vi.mock('../read', async () => {
  class ReadError extends Error { constructor(m: string, public status: number) { super(m); } }
  return { ReadError, oneAccount: async () => db.account, readableAccounts: async () => [db.account] };
});

const { previewChange, applyChange, undoChange } = await import('./service');

// a tiny Amazon: SP keyword bids
let bids: Record<string, number> = {};
const puts: unknown[] = [];
let denyWrites = false;
const amazon = vi.fn(async (url: string, init: RequestInit) => {
  const body = init.body ? JSON.parse(String(init.body)) : {};
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  if (url.endsWith('/sp/keywords/list')) return json({ keywords: (body.keywordIdFilter.include as string[]).filter((id) => id in bids).map((id) => ({ keywordId: id, campaignId: '100', adGroupId: '200', keywordText: `kw${id}`, matchType: 'EXACT', state: 'ENABLED', bid: bids[id] })) });
  if (url.endsWith('/list')) return json({});
  if (url.endsWith('/sp/keywords') && init.method === 'PUT') {
    if (denyWrites) return json({ code: 'UNAUTHORIZED' }, 401);
    puts.push(body);
    body.keywords.forEach((k: { keywordId: string; bid: number }) => { bids[k.keywordId] = k.bid; });
    return json({ keywords: { success: body.keywords.map((k: { keywordId: string }, index: number) => ({ index, keywordId: k.keywordId })), error: [] } });
  }
  throw new Error(`unexpected ${url}`);
});
vi.stubGlobal('fetch', amazon);

const anu = { id: 'u-anu', role: 'EMPLOYEE' as const, department: 'Marketplace' };
const ravi = { id: 'u-ravi', role: 'EMPLOYEE' as const, department: 'Marketplace' };
const bidChange = { accountId: 'acc1', reason: 'ACOS above target', change: { type: 'bid', items: [{ adType: 'SP', targetId: '11', changePercent: 20 }, { adType: 'SP', targetId: '12', bid: 0.8 }] } };

beforeEach(() => {
  db.changes = []; db.settings = null; puts.length = 0; denyWrites = false;
  db.approvers = [{ id: 'ap1', clientId: 'cl-hoi', userId: 'u-anu' }];
  db.account = { id: 'acc1', name: 'Hoi Polloi IN', currency: 'INR', clientId: 'cl-hoi', client: { name: 'Hoi Polloi' }, changesEnabled: true, canWrite: true, profileId: '555', apiHost: 'https://advertising-api-eu.amazon.com', connectionId: 'default' };
  bids = { 11: 1, 12: 1 };
});

describe('Amazon changes', () => {
  it('previews without touching Amazon, and only approvers can apply', async () => {
    const p = await previewChange(ravi, bidChange);
    expect(p.items.map((i) => [i.before, i.after])).toEqual([[1, 1.2], [1, 0.8]]);
    expect(p.canApply).toBe(false);
    expect(p.whyNot.join(' ')).toMatch(/not an Amazon approver/);
    expect(puts).toEqual([]);
    await expect(applyChange(ravi, p.changeId)).rejects.toMatchObject({ status: 403 });
    expect(db.changes[0].status).toBe('PREVIEW');
  });

  it('applies, skips an item changed on Amazon since the preview, and cannot be applied twice', async () => {
    const p = await previewChange(anu, bidChange);
    expect(p.canApply).toBe(true);
    bids[12] = 0.9; // someone changed it in the console meanwhile
    const r = await applyChange(anu, p.changeId);
    expect(r.status).toBe('PARTIAL');
    expect(r.items[0].result).toMatchObject({ ok: true });
    expect(r.items[1].result).toMatchObject({ ok: false, skipped: true });
    expect(puts).toEqual([{ keywords: [{ keywordId: '11', bid: 1.2 }] }]);
    expect(bids).toEqual({ 11: 1.2, 12: 0.9 });
    await expect(applyChange(anu, p.changeId)).rejects.toMatchObject({ status: 409 });
  });

  it('stops every apply behind the kill switch, but undo still works', async () => {
    const p = await previewChange(anu, bidChange);
    await applyChange(anu, p.changeId);
    db.settings = { id: 'default', changesPaused: true, pauseReason: 'checking a bug' };
    const p2 = await previewChange(anu, { ...bidChange, change: { type: 'bid', items: [{ adType: 'SP', targetId: '11', bid: 1.3 }] } });
    expect(p2.canApply).toBe(false);
    await expect(applyChange(anu, p2.changeId)).rejects.toThrow(/paused by an admin: checking a bug/);
    const u = await undoChange(anu, p.changeId);
    expect(u.status).toBe('UNDONE');
    expect(bids).toEqual({ 11: 1, 12: 1 });
  });

  it('undo leaves alone an item changed again on Amazon', async () => {
    const p = await previewChange(anu, bidChange);
    await applyChange(anu, p.changeId);
    bids[11] = 1.1;
    const u = await undoChange(anu, p.changeId);
    expect(u.status).toBe('UNDO_PARTIAL');
    expect(bids[11]).toBe(1.1);
    expect(bids[12]).toBe(1);
  });

  it('refuses accounts with changes off or read-only access, and expired previews', async () => {
    db.account.changesEnabled = false;
    const p = await previewChange(anu, bidChange);
    expect(p.whyNot.join(' ')).toMatch(/not switched on/);
    await expect(applyChange(anu, p.changeId)).rejects.toMatchObject({ status: 409 });
    db.account.changesEnabled = true;
    db.changes[0].expiresAt = new Date(Date.now() - 1000);
    await expect(applyChange(anu, p.changeId)).rejects.toThrow(/older than 30 minutes/);
    expect(db.changes[0].status).toBe('EXPIRED');
  });

  it('marks an account read-only when Amazon refuses the write', async () => {
    const p = await previewChange(anu, bidChange);
    denyWrites = true;
    const r = await applyChange(anu, p.changeId);
    expect(r.status).toBe('FAILED');
    expect(db.account.canWrite).toBe(false);
    expect(r.note).toMatch(/read-only/);
  });

  it('refuses a step above the limits before saving anything', async () => {
    await expect(previewChange(anu, { ...bidChange, change: { type: 'bid', items: [{ adType: 'SP', targetId: '11', bid: 2 }] } })).rejects.toThrow(/at most 30%/);
    expect(db.changes).toEqual([]);
  });
});
