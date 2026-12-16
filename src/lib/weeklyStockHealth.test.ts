import { describe, expect, it } from 'vitest';
import { mondayOf, weeklyHealth } from './weeklyStockHealth';
import type { StockLine, StockView } from './kamHome';

const line = (o: Partial<StockLine>): StockLine => ({ platform: 'Amazon', sku: 'S1', product: 'Soap', stock: 0, inbound: 0, perDay: 1, cover: null, coverAll: null, reorder: 0, state: 'ok', ...o });
const view = (lines: StockLine[]): StockView => ({ tracked: lines.length, lines, out: lines.filter((l) => l.state === 'out').length, low: lines.filter((l) => l.state === 'low').length, slow: lines.filter((l) => l.state === 'slow').length, healthy: lines.filter((l) => l.state === 'ok').length });

describe('weeklyHealth', () => {
  it('lists out-of-stock, low and slow products with what to send', () => {
    const h = weeklyHealth('Lenyes', view([
      line({ sku: 'A', state: 'out', perDay: 2, reorder: 40 }),
      line({ sku: 'B', state: 'low', stock: 10, inbound: 5, perDay: 1, coverAll: 15, reorder: 5 }),
      line({ sku: 'C', state: 'slow', stock: 300, perDay: 0, coverAll: null }),
      line({ sku: 'D', state: 'ok', stock: 60, perDay: 1, coverAll: 60 }),
    ]), '2026-12-21');
    expect(h.title).toBe('Lenyes: inventory health, week of 2026-12-21');
    expect(h.urgent).toBe(true);
    expect(h.description).toContain('OUT OF STOCK, still selling: send stock or raise the PO today (1)');
    expect(h.description).toContain('send 40');
    expect(h.description).toContain('10 in stock + 5 on the way, 15 days left, send 5');
    expect(h.description).toContain('300 in stock, no sales in the period');
    expect(h.counts).toEqual({ out: 1, low: 1, slow: 1, healthy: 1, tracked: 4 });
  });
  it('still makes a task when there is no stock figure', () => {
    const h = weeklyHealth('Fulva', view([]), '2026-12-21');
    expect(h.urgent).toBe(false);
    expect(h.description).toContain('no stock figure for Fulva');
  });
  it('says all healthy when nothing needs action', () => {
    expect(weeklyHealth('Brita', view([line({ stock: 60, coverAll: 60 })]), '2026-12-21').description).toContain('Every tracked product is healthy');
  });
});

describe('mondayOf', () => {
  it('finds the Monday of the week', () => {
    expect(mondayOf('2026-12-21')).toBe('2026-12-21');
    expect(mondayOf('2026-12-16')).toBe('2026-12-14');
    expect(mondayOf('2026-12-20')).toBe('2026-12-14');
  });
});
