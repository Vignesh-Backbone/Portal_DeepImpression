/**
 * The warehouse pool as a workbook file: reading the tabs out of an .xlsx, and writing the whole file back.
 * The Desk keeps the pool in one Google Sheet but only talks to Google Drive: it downloads the sheet as .xlsx,
 * changes the rows, and uploads the whole file again. So the file is always written from scratch here, including
 * the "Stock" tab of formulas and the "Read_me" tab. No network in this file.
 */
import * as XLSX from 'xlsx';
import { OPTIONAL_COLUMNS, OPTIONAL_TABS, TABS, platformsOf, toCells, toRows, type Book, type TabName } from '@/lib/wms/pool';

const NAMES = Object.keys(TABS) as TabName[];
const dayOf = (d: Date) => new Date(d.getTime() + 12 * 3600_000).toISOString().slice(0, 10); // noon-shift: a date cell must not slip a day on time zones

/** The tabs of a workbook, or the names of the tabs that are missing or have lost a column. */
export function parseWorkbook(file: Buffer): { book: Book; missing: [] } | { book: null; missing: string[] } {
  const wb = XLSX.read(file, { type: 'buffer', cellDates: true });
  const book = {} as Book, missing: string[] = [];
  for (const name of NAMES) {
    const ws = wb.Sheets[name];
    const values = ws ? (XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }) as unknown[][]) : [];
    const head = (values[0] ?? []).map((c) => String(c ?? '').trim());
    if (!ws && OPTIONAL_TABS.includes(name)) { book[name] = []; continue; }
    if (!ws || TABS[name].some((c) => !head.includes(c) && !(OPTIONAL_COLUMNS[name] ?? []).includes(c))) { missing.push(name); continue; }
    book[name] = toRows(values.map((r) => r.map((c) => (c instanceof Date ? dayOf(c) : c))));
  }
  return missing.length ? { book: null, missing } : { book, missing: [] };
}

const README: [string, string][] = [
  ['What this file is', 'The warehouse database of Backbone Desk for Jins, Nibit and Brandex (one stock pool, split by platform).'],
  ['IMPORTANT', 'Make changes in the Desk (Warehouse > Jins · Nibit · Brandex), not here. The Desk rewrites this whole file on every save, so anything typed here at the same moment can be lost. Never rename a tab or change the first row of a tab.'],
  ['Items', 'One row per product. item_code is the ASIN (else the FSN, else the seller SKU) used in every other tab. Add products in the Desk; review = CLIENT means a client added it and Backbone has not checked it yet.'],
  ['Ledger', 'Every movement of stock. sellable and unsellable are changes: + in, - out. Stock on hand is the sum of this tab.'],
  ['Allocations', 'Stock set aside for a platform. qty is a change: + allocate, - release or used by a dispatch.'],
  ['Shipments / Shipment_Lines', 'A shipment plan booked for a platform. PLANNED blocks the stock. DISPATCHED takes it out of the warehouse. DELIVERED when the delivery GRN is entered.'],
  ['Inwards / Inward_Lines', 'Stock coming in: a shipment the client created to the Backbone warehouse. EXPECTED until the warehouse counts it; RECEIVED (the inward GRN) adds it to the Ledger.'],
  ['Dispatches', 'The daily dispatch tracker: Easy Ship, Website and CRED orders sent out each day, one row per product. Each row also has a Ledger row (stock out) and an Allocations row (off the platform).'],
  ['Order_Drafts', 'Orders pulled from Shiprocket (Website) and EasyEcom (CRED), one row per order and product, with no customer details. DRAFT until the warehouse team confirms the day in the Desk; then CONFIRMED with the Daily dispatch number.'],
  ['Sku_Map', 'Which warehouse item a Shiprocket or EasyEcom SKU is. A combo has one row per item, qty_per = units of that item in one combo. Set in the Desk when an order\'s SKU is not recognised.'],
  ['Movements', 'Every movement of stock from one location to another (Not allocated, a platform, Damaged · platform, Returns · platform, or in/out of the warehouse), one row per product. Written with each action; the reports read it.'],
  ['Locations', 'Sellable stock sits in "Not allocated" or a platform location (its allocation). Unsellable stock is in the Ledger\'s unsellable column, with bin DAMAGED or RETURNS and the platform it belongs to.'],
  ['Platforms / Entities', 'The platforms stock is split by, and the billing companies. Add a row to add one.'],
  ['Stock', 'Worked out by formulas from the other tabs. Nothing to type.'],
];

/** The whole workbook, written fresh from the rows. */
export function buildWorkbook(book: Book): Buffer {
  const wb = XLSX.utils.book_new();
  const add = (name: string, rows: (string | number | { f: string })[][], widths: number[]) => {
    const ws = XLSX.utils.aoa_to_sheet(rows.map((r) => r.map((c) => (typeof c === 'object' ? { t: 'n', f: c.f } : c))));
    ws['!cols'] = widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  add('Read_me', [['tab', 'what it holds'], ...README], [28, 120]);
  for (const name of NAMES) add(name, [[...TABS[name]], ...book[name].map((r) => toCells(name, r))], TABS[name].map((c) => (/description|note/.test(c) ? 44 : 16)));

  const platforms = platformsOf(book), col = (i: number) => XLSX.utils.encode_col(i);
  const head = ['item_code', 'description', 'brand', 'sellable_on_hand', 'unsellable_on_hand', 'blocked_in_plans', 'expected_inward', ...platforms.map((p) => `allocated_${p}`), 'allocated_total', 'unallocated'];
  const total = col(7 + platforms.length);
  const rows = book.Items.filter((i) => String(i.item_code)).map((it, k) => {
    const i = k + 2;
    return [
      it.item_code, it.description ?? '', it.brand ?? '',
      { f: `SUMIFS(Ledger!E:E,Ledger!C:C,A${i})` }, { f: `SUMIFS(Ledger!F:F,Ledger!C:C,A${i})` },
      { f: `SUMPRODUCT((Shipment_Lines!$B$2:$B$5000=A${i})*(COUNTIFS(Shipments!$A$2:$A$2000,Shipment_Lines!$A$2:$A$5000,Shipments!$B$2:$B$2000,"PLANNED")>0)*(Shipment_Lines!$C$2:$C$5000))` },
      { f: `SUMPRODUCT((Inward_Lines!$B$2:$B$5000=A${i})*(COUNTIFS(Inwards!$A$2:$A$2000,Inward_Lines!$A$2:$A$5000,Inwards!$B$2:$B$2000,"EXPECTED")>0)*(Inward_Lines!$C$2:$C$5000))` },
      ...platforms.map((p) => ({ f: `SUMIFS(Allocations!E:E,Allocations!C:C,A${i},Allocations!D:D,"${p.replace(/"/g, '""')}")` })),
      platforms.length ? { f: `SUM(H${i}:${col(6 + platforms.length)}${i})` } : 0, { f: `D${i}-${total}${i}` },
    ];
  });
  add('Stock', [head, ...rows], head.map((c) => (c === 'description' ? 44 : 18)));
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
