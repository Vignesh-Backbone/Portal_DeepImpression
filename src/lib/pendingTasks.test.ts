import { describe, expect, it } from 'vitest';
import { groupPending, myPending } from './pendingTasks';
import type { GridTask } from './taskGrid';
import { approvalDecision, brandDecisions, cashDecisions, rankDecisions, uploadDecisions } from './decisions';

const P = (id: string, name: string) => ({ id, name, avatarUrl: null });
const T = (o: Partial<GridTask> & { id: string }): GridTask => ({ humanId: `TASK-${o.id}`, title: o.id, status: 'TO_DO', priority: 'P2', ...o });
const today = '2026-12-09';

describe('pending tasks on the dashboard', () => {
  const tasks = [
    T({ id: '1', assignee: P('me', 'Vineeth'), priority: 'P2', dueDate: '2026-12-08T06:00:00Z', client: { id: 'int', name: 'Internal' } }),
    T({ id: '2', assignee: P('me', 'Vineeth'), priority: 'P0', client: { id: 'int', name: 'Internal' } }),
    T({ id: '3', assignee: P('me', 'Vineeth'), priority: 'P2', dueDate: '2026-12-07T06:00:00Z', client: { id: 'int', name: 'Internal' } }),
    T({ id: '4', assignee: P('me', 'Vineeth'), status: 'DONE' }),
    T({ id: '5', assignee: P('v', 'Veeresh'), priority: 'P1', client: { id: 'ful', name: 'Fulva' } }),
    T({ id: '6', assignee: P('k', 'Keerthi'), priority: 'P2', dueDate: '2026-12-01T06:00:00Z', client: { id: 'sal', name: 'Salpido' }, participants: [{ userId: 'me', kind: 'COLLABORATOR', user: P('me', 'Vineeth') }] }),
  ];
  it('lists my open tasks by priority, then by due date', () => {
    expect(myPending(tasks, 'me').map((t) => t.id)).toEqual(['2', '6', '3', '1']);
  });
  it('groups the rest by person, most urgent group first, leaving me out', () => {
    const g = groupPending(tasks, 'person', today, 'me');
    expect(g.map((x) => x.name)).toEqual(['Veeresh', 'Keerthi']);
    expect(g[1]).toMatchObject({ open: 1, overdue: 1 });
  });
  it('groups by brand', () => {
    const g = groupPending(tasks, 'brand', today);
    expect(g.map((x) => [x.name, x.open])).toEqual([['Internal', 3], ['Fulva', 1], ['Salpido', 1]]);
  });
});

describe('needs your decision', () => {
  const sig = (tone: 'bad' | 'warn' | 'good', area: string, title: string) => ({ tone, area, brandName: 'Fulva', platform: 'Flipkart', title, detail: 'd', action: 'a' });
  const brands = [{ slug: 'fulva', name: 'Fulva', kam: 'Veeresh', signals: [sig('warn', 'sales', 'Sales down'), sig('warn', 'stock', '3 products low'), sig('bad', 'wallet', 'Ads balance low'), sig('good', 'sales', 'Up'), sig('bad', 'data', 'Stale')] }];
  it('gives a KAM the brand calls: red ones, and amber wallet, stock and plan', () => {
    const d = brandDecisions(brands, true);
    expect(d.map((x) => x.label)).toEqual(['Ad wallet recharge', 'Stock / PO requirement']);
    expect(d[0].brand).toBe('Fulva');
  });
  it('gives someone who sees every brand only the red ones, with the KAM named', () => {
    const d = brandDecisions(brands, false);
    expect(d).toHaveLength(1);
    expect(d[0].brand).toBe('Fulva (Veeresh)');
  });
  it('says so when there is no money data yet', () => {
    const d = cashDecisions({ today, bankTotal: null, bankAsOf: null, tallyThrough: null, receivables: [], dueSoon: [] });
    expect(d).toHaveLength(1);
    expect(d[0].title).toContain('cannot be read yet');
  });
  it('flags payments that are more than the bank balance, and money to collect', () => {
    const d = cashDecisions({ today, bankTotal: 50_000, bankAsOf: '2026-12-07', tallyThrough: '2026-12-06', receivables: [{ party: 'Fulva', outstanding: 120_000 }, { party: 'Paid', outstanding: 0 }], dueSoon: [{ name: 'Rent', date: '2026-12-10', amount: 80_000 }] });
    expect(d[0]).toMatchObject({ tone: 'bad', label: 'Cash flow' });
    expect(d.find((x) => x.label === 'Money to collect')!.title).toContain('1 client');
    expect(d.some((x) => x.label === 'Payments due')).toBe(false);
  });
  it('counts approvals and overdue uploads, and puts red first', () => {
    expect(approvalDecision(0, 0)).toEqual([]);
    expect(approvalDecision(2, 1)[0].title).toBe('3 approvals waiting for you');
    expect(uploadDecisions(['TALLY', 'BANK'], { TALLY: '2026-12-06', BANK: '2026-11-20' }, today).map((x) => x.title)).toEqual(['Bank statements are due']);
    const D = (tone: 'bad' | 'warn', label: string) => ({ tone, label, title: label, detail: '', href: '/' });
    const r = rankDecisions([D('warn', 'cash'), D('bad', 'cash2')], Array.from({ length: 9 }, (_, i) => D('bad', `brand${i}`)));
    expect(r.map((x) => x.label)).toEqual(['cash2', 'cash', 'brand0', 'brand1', 'brand2', 'brand3', 'brand4']);
    expect(rankDecisions([], Array.from({ length: 9 }, (_, i) => D('bad', `b${i}`)))).toHaveLength(8);
  });
});
