import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/planningServer', () => ({ loadPlanning: vi.fn() }));
vi.mock('@/lib/notifications', () => ({ createNotification: vi.fn() }));

import { stockTaskText, stockTaskTitle } from './stockPoTasks';
import type { StockLine } from './planning';

const l = (o: Partial<StockLine>): StockLine => ({ platform: 'Amazon.in', sku: 'A1', product: 'Jar', model: 'FBA', drr: 10, stock: 50, inbound: 0, cover: 5, qty: 0, action: 'ENOUGH', urgent: false, value: 0, ...o });

describe('stock and PO task', () => {
  it('is not made when every SKU has enough', () => {
    expect(stockTaskText('Fulva', 'fulva', [l({}), l({ action: 'NO_SALES' })])).toBeNull();
  });
  it('is not made for missing figures alone', () => {
    expect(stockTaskText('Fulva', 'fulva', [l({ action: 'SET_TYPE' }), l({ action: 'NO_STOCK_FIGURE', stock: null })])).toBeNull();
  });
  it('says what to raise and send, urgent first, and where the working is', () => {
    const text = stockTaskText('Fulva', 'fulva', [
      l({ sku: 'P1', model: 'PO', action: 'RAISE_PO', qty: 300, cover: 10 }),
      l({ sku: 'F1', action: 'SEND_FBA', qty: 500, urgent: true }),
      l({ sku: 'U1', action: 'SET_TYPE' }), l({ sku: 'N1', action: 'NO_STOCK_FIGURE', stock: null }),
    ])!;
    expect(text).toContain('Raise PO: 1 product, 300 units.');
    expect(text).toContain('Send to FBA: 1 product, 500 units.');
    expect(text).toContain('Left out: 1 with no stock figure, 1 not marked FBA or PO.');
    expect(text.indexOf('(F1,')).toBeLessThan(text.indexOf('(P1,'));
    expect(text).toContain('/planning?brand=fulva&tab=stock');
  });
  it('is named by brand and day, so it is made once a day', () => {
    expect(stockTaskTitle('Fulva', '2026-12-28')).toBe('Stock and PO check · Fulva · 28 Dec');
  });
});
