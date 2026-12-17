import { describe, expect, it } from 'vitest';
import { buildPool, channelPlatform, damageProblem, forPlatforms, inspectProblem, inwardProblem, moveProblem, returnProblem, type Book } from './pool';
import { GENERAL, buildMovements, movementsCsv, newItem } from './locations';

const book = (): Book => ({
  Items: [
    { item_code: 'B0H3QBGP7F', fsn: '', description: 'Power Bank PV201', brand: 'Salpido', active: 'yes', seller_sku: 'SAL-PV201' },
    { item_code: 'B0H9XLDFCW / B0FKNB8G74', fsn: 'ACCG000000000001', description: 'Smart Tag', brand: 'Salpido', active: 'yes' },
  ],
  Ledger: [
    { move_id: 'M00001', date: '2026-12-01', item_code: 'B0H3QBGP7F', type: 'OPENING', sellable: 100, unsellable: 4, at: '2026-12-01T05:00:00Z' },
    { move_id: 'M00002', date: '2026-12-10', item_code: 'B0H3QBGP7F', type: 'DISPATCH', sellable: -10, unsellable: 0, platform: 'D2C & CRED', ref_type: 'DAILY', ref_no: 'DD-2612-0001', at: '2026-12-10T05:00:00Z' },
    { move_id: 'M00003', date: '2026-12-18', item_code: 'B0H3QBGP7F', type: 'RETURN', sellable: 0, unsellable: 3, platform: 'Amazon', bin: 'RETURNS', at: '2026-12-18T05:00:00Z' },
  ],
  Allocations: [
    { alloc_id: 'A00001', date: '2026-12-01', item_code: 'B0H3QBGP7F', platform: 'Amazon', qty: 30, note: '', at: '2026-12-01T06:00:00Z' },
    { alloc_id: 'A00002', date: '2026-12-01', item_code: 'B0H3QBGP7F', platform: 'D2C & CRED', qty: 40, note: '', at: '2026-12-01T06:00:00Z' },
    { alloc_id: 'A00003', date: '2026-12-10', item_code: 'B0H3QBGP7F', platform: 'D2C & CRED', qty: -10, note: 'Used by DD-2612-0001 (Website)', at: '2026-12-10T05:00:00Z' },
  ],
  Shipments: [{ shipment_no: 'SHP-2612-0001', status: 'PLANNED', platform: 'Amazon' }],
  Shipment_Lines: [{ shipment_no: 'SHP-2612-0001', item_code: 'B0H3QBGP7F', qty_planned: 25 }],
  Inwards: [], Inward_Lines: [],
  Platforms: [{ platform: 'Amazon', active: 'yes' }, { platform: 'Flipkart', active: 'yes' }, { platform: 'D2C & CRED', active: 'yes' }],
  Entities: [{ entity: 'Jins' }],
  Dispatches: [], Order_Drafts: [], Sku_Map: [],
  Movements: [{ move_no: 'V00001', date: '2026-12-18', item_code: 'B0H3QBGP7F', type: 'RETURN', qty: 3, from_loc: 'Returned by Amazon', to_loc: 'Returns · Amazon', ref_no: 'MV-2612-0001', by: 'Chandan', at: '2026-12-18T05:00:00Z' }],
});

describe('warehouse locations', () => {
  it('keeps unsellable units per bin and platform', () => {
    const i = buildPool(book()).items[0];
    expect(i.bad).toEqual({ 'DAMAGED|': 4, 'RETURNS|Amazon': 3 });
    expect(i.unsellable).toBe(7);
    expect(i).toMatchObject({ onHand: 90, allocated: 60, unallocated: 30, sku: 'SAL-PV201' });
  });

  it('moves only free stock between sellable locations', () => {
    const pool = buildPool(book());
    expect(moveProblem(pool, 'B0H3QBGP7F', 'Amazon', 'Flipkart', 5)).toBeNull(); // 30 allocated, 25 blocked
    expect(moveProblem(pool, 'B0H3QBGP7F', 'Amazon', 'Flipkart', 6)).toMatch(/Only 5 .* blocked/);
    expect(moveProblem(pool, 'B0H3QBGP7F', GENERAL, 'Flipkart', 30)).toBeNull();
    expect(moveProblem(pool, 'B0H3QBGP7F', GENERAL, 'Flipkart', 31)).toMatch(/Only 30/);
    expect(moveProblem(pool, 'B0H3QBGP7F', 'Amazon', 'Amazon', 1)).toMatch(/two different/);
    expect(moveProblem(pool, 'B0H3QBGP7F', 'Amazon', 'Moon', 1)).toMatch(/Choose/);
  });

  it('checks damage, returns and inspections', () => {
    const pool = buildPool(book());
    expect(damageProblem(pool, 'B0H3QBGP7F', 'D2C & CRED', 'D2C & CRED', 30)).toBeNull();
    expect(damageProblem(pool, 'B0H3QBGP7F', 'D2C & CRED', 'D2C & CRED', 31)).toMatch(/Only 30/);
    expect(returnProblem(pool, 'B0H3QBGP7F', 'Myntra', 1)).toMatch(/platform/);
    expect(inspectProblem(pool, 'B0H3QBGP7F', 'RETURNS', 'Amazon', 3, 'SELLABLE', 'Amazon')).toBeNull();
    expect(inspectProblem(pool, 'B0H3QBGP7F', 'RETURNS', 'Amazon', 4, 'SELLABLE', 'Amazon')).toMatch(/Only 3/);
    expect(inspectProblem(pool, 'B0H3QBGP7F', 'DAMAGED', '', 4, 'DAMAGED', '')).toMatch(/already in Damaged/);
    expect(inspectProblem(pool, 'B0H3QBGP7F', 'DAMAGED', '', 4, 'DISPOSE', '')).toBeNull();
  });

  it('lets inward lines name a platform location', () => {
    const pool = buildPool(book());
    expect(inwardProblem(pool, [{ code: 'B0H3QBGP7F', qty: 5, platform: 'Flipkart' }])).toBeNull();
    expect(inwardProblem(pool, [{ code: 'B0H3QBGP7F', qty: 5, platform: 'Moon' }])).toMatch(/not a platform/);
    expect(inwardProblem(pool, [{ code: 'NEW', qty: 5 }])).toMatch(/New product/);
  });

  it('uses D2C & CRED for Website and CRED until they are split', () => {
    expect(channelPlatform(['Amazon', 'D2C & CRED'], 'Website')).toBe('D2C & CRED');
    expect(channelPlatform(['Amazon', 'D2C', 'CRED'], 'Website')).toBe('D2C');
    expect(channelPlatform(['Amazon', 'D2C', 'CRED'], 'CRED')).toBe('CRED');
    expect(channelPlatform(['Amazon', 'D2C', 'CRED'], 'Easy Ship')).toBe('Amazon');
  });

  it('turns older rows into moves without counting a dispatch twice', () => {
    const b = book(), names = new Map([['B0H3QBGP7F', 'PV201']]);
    const moves = buildMovements(b.Movements, b.Ledger, b.Allocations, names);
    const kinds = moves.map((m) => `${m.type}:${m.qty}:${m.from}>${m.to}`);
    expect(kinds).toContain('OPENING:100:Opening stock>Not allocated');
    expect(kinds).toContain('OPENING:4:Opening stock>Damaged · Not set');
    expect(kinds).toContain('ALLOCATE:30:Not allocated>Amazon');
    expect(kinds).toContain('DAILY:10:D2C & CRED>Out · D2C & CRED');
    expect(kinds.filter((k) => k.startsWith('RETURN'))).toEqual(['RETURN:3:Returned by Amazon>Returns · Amazon']); // the new row, not the ledger row again
    expect(moves).toHaveLength(6);
    expect(moves[0].date).toBe('2026-12-18'); // newest first
    expect(movementsCsv(moves.slice(0, 1))).toMatch(/^Date,Reference,Type.*\n2026-12-18,MV-2612-0001,Return received,B0H3QBGP7F,PV201,3,Returned by Amazon,Returns · Amazon,,Chandan$/);
  });

  it('shows a client only the moves and unsellable units of its platforms', () => {
    const pool = forPlatforms(buildPool(book()), ['Amazon']);
    expect(pool.items[0].bad).toEqual({ 'RETURNS|Amazon': 3 });
    expect(pool.movements.every((m) => [m.from, m.to].some((l) => l.includes('Amazon')))).toBe(true);
    expect(pool.movements.length).toBe(2);
  });
});

describe('new products', () => {
  const rows = book().Items;
  const base = { asin: '', fsn: '', sellerSku: '', ean: '', hsn: '', name: 'Neck Massager NM01', brand: 'Salpido', category: '', mrp: '', unitsPerBox: '', reorder: '' };
  it('uses the ASIN, else the FSN, else the seller SKU as the item code', () => {
    expect(newItem(rows, { ...base, asin: 'b0hc6y5l1g', sellerSku: 'SAL-NM01' }, 'Shiva (client)', 't', true)).toMatchObject({ row: { item_code: 'B0HC6Y5L1G', seller_sku: 'SAL-NM01', review: 'CLIENT', added_by: 'Shiva (client)' } });
    expect(newItem(rows, { ...base, fsn: 'ACCH1234567890AB' }, 'x', 't', false)).toMatchObject({ row: { item_code: 'ACCH1234567890AB', review: '' } });
    expect(newItem(rows, { ...base, sellerSku: 'SAL-NM01' }, 'x', 't', false)).toMatchObject({ row: { item_code: 'SAL-NM01' } });
  });
  it('refuses missing or malformed identities and duplicates', () => {
    expect(newItem(rows, base, 'x', 't', true)).toEqual({ error: expect.stringMatching(/at least one/) });
    expect(newItem(rows, { ...base, asin: 'B0H3' }, 'x', 't', true)).toEqual({ error: expect.stringMatching(/10 letters/) });
    expect(newItem(rows, { ...base, asin: 'B0H3QBGP7F' }, 'x', 't', true)).toEqual({ error: expect.stringMatching(/already in the product list \(Power Bank PV201\)/) });
    expect(newItem(rows, { ...base, asin: 'B0FKNB8G74' }, 'x', 't', true)).toEqual({ error: expect.stringMatching(/already/) }); // second ASIN of a combined code
    expect(newItem(rows, { ...base, sellerSku: 'sal-pv201' }, 'x', 't', true)).toEqual({ error: expect.stringMatching(/seller SKU is already/) });
    expect(newItem(rows, { ...base, asin: 'B0HC6Y5L1G', ean: '12ab' }, 'x', 't', true)).toEqual({ error: expect.stringMatching(/EAN/) });
    expect(newItem(rows, { ...base, asin: 'B0HC6Y5L1G', mrp: '-5' }, 'x', 't', true)).toEqual({ error: expect.stringMatching(/MRP/) });
  });
  it('keeps the code when Backbone edits a product', () => {
    expect(newItem(rows.slice(1), { ...base, sellerSku: 'SAL-PV201-NEW' }, 'x', 't', false, 'B0H3QBGP7F')).toMatchObject({ row: { item_code: 'B0H3QBGP7F', seller_sku: 'SAL-PV201-NEW' } });
  });
});

describe('undoing an entry', () => {
  it('allows only entries in the movement register, once, and not daily dispatches', async () => {
    const { undoProblem, buildPool: build } = await import('./pool');
    const b = book();
    expect(undoProblem(b, 'MV-2612-0001')).toBeNull();
    expect(undoProblem(b, 'DD-2612-0001')).toMatch(/Take back/);
    expect(undoProblem(b, 'MV-2612-0099')).toMatch(/before corrections/);
    b.Movements.push({ move_no: 'V00002', date: '2026-12-19', item_code: 'B0H3QBGP7F', type: 'UNDO', qty: 3, from_loc: 'Returns · Amazon', to_loc: 'Returned by Amazon', ref_no: 'MV-2612-0001', at: '2026-12-19T05:00:00Z' });
    expect(undoProblem(b, 'MV-2612-0001')).toMatch(/already been undone/);
    expect(build(b).movements.some((m) => m.undo)).toBe(false);
    b.Shipments.push({ shipment_no: 'SHP-2612-0002', status: 'DELIVERED' });
    b.Movements.push({ move_no: 'V00003', date: '2026-12-19', item_code: 'B0H3QBGP7F', type: 'DISPATCH', qty: 1, from_loc: 'Amazon', to_loc: 'Out · Amazon', ref_no: 'SHP-2612-0002', at: '2026-12-19T06:00:00Z' });
    expect(undoProblem(b, 'SHP-2612-0002')).toMatch(/delivery GRN/);
  });
});
