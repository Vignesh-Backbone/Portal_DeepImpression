import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown> & { id: string };
const db = vi.hoisted(() => ({ tasks: [] as Row[], recs: [] as Row[], notes: [] as string[], told: [] as string[], kam: true }));
vi.mock('@/lib/prisma', () => {
  const update = (list: () => Row[]) => async ({ where, data }: { where: { id: string }; data: object }) => Object.assign(list().find((x) => x.id === where.id)!, data);
  return { prisma: {
    brandProduct: { findMany: async () => [] },
    client: { findMany: async () => [{ id: 'c1', name: 'BSY & Malano', brands: [], accountLeadId: 'kam', accountLead: { isActive: db.kam } }] },
    task: { create: async ({ data }: { data: object }) => { const t = { id: `t${db.tasks.length + 1}`, deletedAt: null, doneAt: null, updatedAt: new Date(), ...data } as Row; db.tasks.push(t); return t; }, findUnique: async ({ where }: { where: { id: string } }) => db.tasks.find((t) => t.id === where.id) ?? null, update: update(() => db.tasks) },
    productActionTask: { create: async ({ data }: { data: object }) => { db.recs.push({ id: `r${db.recs.length + 1}`, finishedAt: null, ...data } as Row); }, findFirst: async ({ where }: { where: { brand: string; group: string } }) => db.recs.filter((r) => r.brand === where.brand && r.group === where.group).at(-1) ?? null, update: update(() => db.recs) },
  } };
});
vi.mock('@/lib/notifications', () => ({ createNotification: async (...a: string[]) => { db.told.push(a[3]); } }));
vi.mock('@/lib/taskHistory', () => ({ createTaskHistory: async () => {} }));
vi.mock('@/lib/taskTimelineServer', () => ({ holidaysAhead: async () => new Set() }));
vi.mock('@/lib/taskIds', () => ({ generateHumanId: async () => `TASK-${db.tasks.length + 1}` }));
vi.mock('@/lib/brandCasesServer', () => ({ noteOnTask: async (_t: string, _u: string, text: string) => { db.notes.push(text); } }));
vi.mock('@/lib/commandCentreDrive', () => ({ loadStockFiles: async () => new Map() }));

import { syncBrandTasks } from '@/lib/productActionTasks';
import type { StockRow } from '@/lib/productActions';

const row = (asin: string, available: number): StockRow => ({ sku: `S-${asin}`, asin, name: asin, active: true, fba: true, price: 100, available, transfer: 0, reserved: 0, inbound: 0, research: 0, fbm: 0, units: [300, 600, 900, 1800], inStock: [30, 60, 90, 180] });
const files = (runDate: string, rows: StockRow[]) => ({ now: { brand: 'bsy-india', runDate, marketplace: 'amazon.in', rows, ads: null }, earlier: null });

describe('daily product action tasks', () => {
  beforeEach(() => { db.tasks = []; db.recs = []; db.notes = []; db.told = []; db.kam = true; });

  it('makes one task for the account lead, refreshes it, marks it done, and starts again when the problem returns', async () => {
    expect(await syncBrandTasks('bsy-india', files('2026-12-16', [row('A', 50), row('B', 300)]))).toMatchObject({ created: 1 });
    expect(db.tasks[0]).toMatchObject({ title: 'BSY India: Send stock to FBA', assigneeId: 'kam', clientId: 'c1', status: 'TO_DO' });
    expect(db.tasks[0].description).toContain('Send 150 units'); expect(db.told).toEqual(['New task: Send stock to FBA (1).']);
    // the same morning again: nothing changes
    await syncBrandTasks('bsy-india', files('2026-12-16', [row('A', 50), row('B', 300)])); expect(db.tasks).toHaveLength(1); expect(db.notes).toEqual([]);
    expect(await syncBrandTasks('bsy-india', files('2026-12-17', [row('A', 40), row('B', 100)]))).toMatchObject({ updated: 1, created: 0 });
    expect(db.tasks[0].description).toContain('2 items'); expect(db.notes).toHaveLength(1); expect(db.notes[0]).toContain('(B)'); expect(db.notes[0]).not.toContain('(A)');
    expect(await syncBrandTasks('bsy-india', files('2026-12-18', [row('A', 300), row('B', 300)]))).toMatchObject({ finished: 1 });
    expect(db.tasks[0].status).toBe('DONE');
    expect(await syncBrandTasks('bsy-india', files('2026-12-19', [row('A', 40)]))).toMatchObject({ created: 1 }); expect(db.tasks).toHaveLength(2);
  });
  it('keeps a description someone rewrote, and leaves a task a person just finished alone', async () => {
    await syncBrandTasks('bsy-india', files('2026-12-16', [row('A', 50)]));
    db.tasks[0].description = 'My own words';
    await syncBrandTasks('bsy-india', files('2026-12-17', [row('A', 40)])); expect(db.tasks[0].description).toBe('My own words');
    Object.assign(db.tasks[0], { status: 'DONE', doneAt: new Date() });
    expect(await syncBrandTasks('bsy-india', files('2026-12-18', [row('A', 30)]))).toMatchObject({ created: 0 });
  });
  it('makes nothing for a brand without an active account lead', async () => {
    db.kam = false;
    expect(await syncBrandTasks('bsy-india', files('2026-12-16', [row('A', 50)]))).toHaveProperty('skipped'); expect(db.tasks).toEqual([]);
  });
});
