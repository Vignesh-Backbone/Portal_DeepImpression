import { describe, expect, it } from 'vitest';
import { dailyProblem, dailySummary, inwardProblem, allocationProblem, bookingProblem, buildPool, forPlatforms, nextId, nextNo, parseFile, fileRef, toCells, toRows, type Book } from './pool';

const book = (): Book => ({
  Items: [{ item_code: 'A1', fsn: '', description: 'Earbuds', brand: 'boAt', uom: 'PCS', reorder_level: 10, active: 'yes' }, { item_code: 'B2', fsn: '', description: 'Cable', brand: 'GDOT', uom: 'PCS', reorder_level: '', active: 'yes' }],
  Ledger: [
    { move_id: 'M00001', date: '2026-12-01', item_code: 'A1', type: 'OPENING', sellable: 500, unsellable: 3 },
    { move_id: 'M00002', date: '2026-12-03', item_code: 'A1', type: 'DISPATCH', sellable: -100, unsellable: 0 },
    { move_id: 'M00003', date: '2026-12-01', item_code: 'B2', type: 'OPENING', sellable: 40, unsellable: 0 },
  ],
  Allocations: [{ alloc_id: 'A00001', item_code: 'A1', platform: 'Amazon', qty: 300 }, { alloc_id: 'A00002', item_code: 'A1', platform: 'Blinkit', qty: 50 }],
  Shipments: [{ shipment_no: 'SHP-2612-0001', status: 'PLANNED', platform: 'Amazon' }, { shipment_no: 'SHP-2612-0002', status: 'CANCELLED', platform: 'Amazon' }, { shipment_no: 'SHP-2612-0003', status: 'DISPATCHED', platform: 'Blinkit' }],
  Shipment_Lines: [{ shipment_no: 'SHP-2612-0001', item_code: 'A1', qty_planned: 120 }, { shipment_no: 'SHP-2612-0002', item_code: 'A1', qty_planned: 999 }, { shipment_no: 'SHP-2612-0003', item_code: 'A1', qty_planned: 100, qty_dispatched: 100, qty_received: '' }],
  Inwards: [{ inward_no: 'IN-2612-0001', status: 'EXPECTED' }],
  Inward_Lines: [{ inward_no: 'IN-2612-0001', item_code: 'B2', qty_invoiced: 60 }],
  Platforms: [{ platform: 'Amazon', active: 'yes' }, { platform: 'Blinkit', active: 'yes' }, { platform: 'Flipkart', active: 'yes' }, { platform: 'Old', active: 'no' }],
  Entities: [{ entity: 'Jins' }, { entity: 'Nibit' }, { entity: 'Brandex' }],
  Dispatches: [], Order_Drafts: [], Sku_Map: [], Movements: [],
});

describe('warehouse pool', () => {
  it('works stock out from the rows', () => {
    const pool = buildPool(book()), a = pool.items[0];
    expect(pool.platforms).toEqual(['Amazon', 'Blinkit', 'Flipkart']);
    expect(a).toMatchObject({ onHand: 400, unsellable: 3, allocated: 350, unallocated: 50, blocked: 120 });
    expect(a.platforms.Amazon).toEqual({ allocated: 300, blocked: 120, free: 180 }); // cancelled and dispatched plans block nothing
    expect(pool.items[1]).toMatchObject({ onHand: 40, expected: 60, allocated: 0, unallocated: 40 });
    expect(pool.shipments[0].no).toBe('SHP-2612-0003'); // newest first
    expect(pool.shipments[0].lines[0].received).toBeNull();
  });
  it('lets a booking take only what its platform has free', () => {
    const pool = buildPool(book());
    expect(bookingProblem(pool, 'Amazon', [{ code: 'A1', qty: 180 }])).toBeNull();
    expect(bookingProblem(pool, 'Amazon', [{ code: 'A1', qty: 100 }, { code: 'A1', qty: 81 }])).toMatch(/only 180 is free for Amazon/);
    expect(bookingProblem(pool, 'Flipkart', [{ code: 'A1', qty: 1 }])).toMatch(/only 0 is free/);
    expect(bookingProblem(pool, 'Amazon', [{ code: 'ZZ', qty: 1 }])).toMatch(/not in the item list/);
    expect(bookingProblem(pool, 'Amazon', [{ code: 'A1', qty: 0 }])).toMatch(/at least one/);
    expect(bookingProblem(pool, 'Old', [{ code: 'A1', qty: 1 }])).toMatch(/platform/);
  });
  it('allocates only unallocated stock and releases only free stock', () => {
    const pool = buildPool(book());
    expect(allocationProblem(pool, 'A1', 'Flipkart', 50)).toBeNull();
    expect(allocationProblem(pool, 'A1', 'Flipkart', 51)).toMatch(/Only 50/);
    expect(allocationProblem(pool, 'A1', 'Amazon', -180)).toBeNull();
    expect(allocationProblem(pool, 'A1', 'Amazon', -181)).toMatch(/Only 180 can be released/);
    expect(allocationProblem(pool, 'A1', 'Amazon', 1.5)).toMatch(/whole number/);
  });
  it('shows a client POC only their platforms', () => {
    const mine = forPlatforms(buildPool(book()), ['Blinkit']);
    expect(mine.platforms).toEqual(['Blinkit']);
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).toMatchObject({ code: 'A1', allocated: 50, onHand: 0, unallocated: 0 });
    expect(Object.keys(mine.items[0].platforms)).toEqual(['Blinkit']);
    expect(mine.shipments.map((s) => s.no)).toEqual(['SHP-2612-0003']);
    expect(mine.inwards.map((w) => w.no)).toEqual(['IN-2612-0001']); // what is on its way in is shared
    expect(forPlatforms(buildPool(book()), []).platforms).toHaveLength(3); // no limit set = all
  });
  it('numbers documents and reads sheet rows', () => {
    expect(nextNo('SHP', ['SHP-2612-0001', 'SHP-2612-0016', 'SHP-2611-0099'], new Date('2026-12-09T05:00:00Z'))).toBe('SHP-2612-0017');
    expect(nextNo('IN', [], new Date('2026-12-31T20:00:00Z'))).toBe('IN-2701-0001'); // already January in India
    expect(nextId('M', ['M00134', 'M00007'], 2)).toBe('M00137');
    expect(toRows([['item_code', 'qty'], ['A1', 5], ['', ''], [' B2 ']])).toEqual([{ item_code: 'A1', qty: 5 }, { item_code: 'B2', qty: '' }]);
    expect(toCells('Platforms', { active: 'yes', platform: 'Amazon', extra: 1 })).toEqual(['Amazon', 'yes']);
    expect(parseFile(fileRef('abc', 'plan|v2.pdf'))).toEqual({ id: 'abc', name: 'plan v2.pdf' });
    expect(parseFile('')).toBeNull();
  });
});

import { buildWorkbook, parseWorkbook } from './poolBook';
import * as XLSX from 'xlsx';

describe('warehouse workbook file', () => {
  it('writes the whole file and reads the same rows back', () => {
    const file = buildWorkbook(book());
    const back = parseWorkbook(file);
    expect(back.missing).toEqual([]);
    expect(buildPool(back.book!).items[0]).toMatchObject({ onHand: 400, allocated: 350, blocked: 120 });
    expect(back.book!.Shipments).toHaveLength(3);
    const wb = XLSX.read(file, { type: 'buffer' });
    expect(wb.SheetNames).toEqual(['Read_me', 'Items', 'Ledger', 'Allocations', 'Shipments', 'Shipment_Lines', 'Inwards', 'Inward_Lines', 'Platforms', 'Entities', 'Dispatches', 'Order_Drafts', 'Sku_Map', 'Movements', 'Stock']);
    expect(wb.Sheets.Stock.D2.f).toBe('SUMIFS(Ledger!E:E,Ledger!C:C,A2)');
    expect(wb.Sheets.Stock.K2.f).toBe('SUM(H2:J2)'); // three platforms switched on
    expect(wb.Sheets.Stock.L2.f).toBe('D2-K2');
  });
  it('refuses a workbook that is not the warehouse database', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['item_code', 'description']]), 'Items');
    const r = parseWorkbook(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
    expect(r.book).toBeNull();
    expect(r.missing).toContain('Items'); // columns missing
    expect(r.missing).toContain('Ledger');
  });
});

describe('shipments to the warehouse and the daily dispatch tracker', () => {
  it('accepts a shipment to the warehouse only for products in the item list', () => {
    const pool = buildPool(book());
    expect(inwardProblem(pool, [{ code: 'B2', qty: 60 }])).toBeNull();
    expect(inwardProblem(pool, [{ code: 'ZZ', qty: 1 }])).toMatch(/not in the product list/);
    expect(inwardProblem(pool, [{ code: 'B2', qty: 0 }])).toMatch(/at least one product/);
    expect(forPlatforms(pool, ['Blinkit']).inwards).toHaveLength(1); // every client contact sees what is on its way in
  });
  it('takes a daily dispatch only from stock that is free for the channel\'s platform', () => {
    const b = book();
    b.Platforms.push({ platform: 'D2C & CRED', active: 'yes' });
    b.Allocations.push({ alloc_id: 'A00003', item_code: 'A1', platform: 'D2C & CRED', qty: 20 });
    const pool = buildPool(b);
    expect(dailyProblem(pool, 'Easy Ship', [{ code: 'A1', qty: 180 }])).toBeNull();            // Amazon: 300 allocated, 120 blocked
    expect(dailyProblem(pool, 'Easy Ship', [{ code: 'A1', qty: 181 }])).toMatch(/only 180 is free for Amazon/);
    expect(dailyProblem(pool, 'Website', [{ code: 'A1', qty: 20 }])).toBeNull();
    expect(dailyProblem(pool, 'CRED', [{ code: 'A1', qty: 21 }])).toMatch(/free for D2C & CRED/);
    expect(dailyProblem(pool, 'Website', [{ code: 'B2', qty: 1 }])).toMatch(/Allocate more/);
    expect(dailyProblem(pool, 'Courier', [{ code: 'A1', qty: 1 }])).toMatch(/Easy Ship, Website or CRED/);
    expect(dailyProblem(buildPool(book()), 'Website', [{ code: 'A1', qty: 1 }])).toMatch(/not in the warehouse's platform list/);
  });
  it('sums the tracker per day and channel, counting an entry\'s orders once', () => {
    const b = book();
    b.Dispatches = [
      { dispatch_id: 'DD-2612-0001/1', date: '2026-12-08', channel: 'Website', platform: 'D2C & CRED', item_code: 'A1', qty: 5, orders: 6 },
      { dispatch_id: 'DD-2612-0001/2', date: '2026-12-08', channel: 'Website', platform: 'D2C & CRED', item_code: 'B2', qty: 2, orders: 6 },
      { dispatch_id: 'DD-2612-0002/1', date: '2026-12-08', channel: 'Easy Ship', platform: 'Amazon', item_code: 'A1', qty: 3, orders: 3 },
      { dispatch_id: 'DD-2612-0003/1', date: '2026-12-09', channel: 'CRED', platform: 'D2C & CRED', item_code: 'A1', qty: 1, orders: 1 },
    ];
    const pool = buildPool(b);
    expect(dailySummary(pool.dispatches)).toEqual([
      { date: '2026-12-09', channels: { CRED: { units: 1, orders: 1 } }, units: 1 },
      { date: '2026-12-08', channels: { 'Easy Ship': { units: 3, orders: 3 }, Website: { units: 7, orders: 6 } }, units: 10 },
    ]);
    expect(forPlatforms(pool, ['Amazon']).dispatches.map((d) => d.channel)).toEqual(['Easy Ship']);
  });
});

describe('a sheet made before the daily tracker existed', () => {
  it('still opens: no Dispatches tab and no invoice_file / created_by columns on Inwards', () => {
    const wb = XLSX.read(buildWorkbook(book()), { type: 'buffer' });
    delete wb.Sheets.Dispatches; wb.SheetNames = wb.SheetNames.filter((n) => n !== 'Dispatches');
    const old = (XLSX.utils.sheet_to_json(wb.Sheets.Inwards, { header: 1, defval: '' }) as unknown[][]).map((r) => r.slice(0, 14));
    expect(old[0]).not.toContain('invoice_file');
    wb.Sheets.Inwards = XLSX.utils.aoa_to_sheet(old);
    const back = parseWorkbook(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
    expect(back.missing).toEqual([]);
    expect(back.book!.Dispatches).toEqual([]);
    const pool = buildPool(back.book!);
    expect(pool.inwards[0]).toMatchObject({ no: 'IN-2612-0001', status: 'EXPECTED', file: '', createdBy: '' });
    expect(pool.dispatches).toEqual([]);
    expect(parseWorkbook(buildWorkbook(back.book!)).missing).toEqual([]); // and the next save adds the new tab and columns
  });
  it('still refuses a sheet that lost a column it needs', () => {
    const wb = XLSX.read(buildWorkbook(book()), { type: 'buffer' });
    wb.Sheets.Ledger = XLSX.utils.aoa_to_sheet([['move_id', 'date']]);
    expect(parseWorkbook(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer).missing).toEqual(['Ledger']);
  });
});

describe('daily dispatch taken back', () => {
  it('a taken-back entry is left out of the tracker and the client view', () => {
    const b = book();
    b.Dispatches = [
      { dispatch_id: 'DD-2612-0001/1', date: '2026-12-09', channel: 'Website', platform: 'Amazon', entity: '', item_code: 'A1', qty: 5, orders: 3, note: '', by: 'x', at: '', reversed_by: 'y', reversed_at: '2026-12-10' },
      { dispatch_id: 'DD-2612-0002/1', date: '2026-12-09', channel: 'Website', platform: 'Amazon', entity: '', item_code: 'A1', qty: 2, orders: 1, note: '', by: 'x', at: '' },
    ];
    const pool = buildPool(b);
    expect(pool.dispatches.find((d) => d.id.startsWith('DD-2612-0001'))!.reversed).toBe(true);
    expect(dailySummary(pool.dispatches)[0].units).toBe(2);
    expect(forPlatforms(pool, []).dispatches).toHaveLength(1);
    expect(forPlatforms(pool, []).drafts).toEqual([]);
  });
});
