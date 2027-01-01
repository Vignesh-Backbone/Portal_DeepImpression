/**
 * A dashboards-only brand's account reconciliation with a platform (HAMMER with Zepto; Vineeth, 1 Jan 2027): against
 * each PO the invoice raised, the GRN and the payment received, with the deductions and what is still open. It is read
 * from the reconciliation workbook the brand keeps on Drive, "<Brand>_<Platform>_Account_Reco_<period>.xlsx", which is
 * built from the platform's own exports (PO lines, GRN, invoices, ledger, payment advice, debit and credit notes).
 * Nothing is worked out again here: the page shows the workbook as it is, so its figures are the workbook's.
 */
export interface RecoBook { name: string; modifiedTime: string; sheets: { name: string; rows: unknown[][] }[] }
export type Cell = string | number | null;
export interface RecoSection { title: string; rows: { cells: Cell[]; kind: 'head' | 'row' | 'sub' | 'note' }[] }
export interface RecoTable { key: string; title: string; hint: string; head: string[]; rows: Cell[][]; show: number[]; filter: number; sort: number }
export interface Reco { platform: string; title: string; about: string; file: string; saved: string; tiles: { label: string; value: number; note: string }[]; sections: RecoSection[]; tables: RecoTable[]; notes: [string, string][] }

const text = (v: unknown) => String(v ?? '').trim();
const isDateHead = (h: string) => /date|paid on|posted on/i.test(h);
/** An Excel day number as "2026-11-08". */
const day = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86_400_000).toISOString().slice(0, 10);
function cell(v: unknown, head = ''): Cell {
  if (v == null || v === '') return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') return !Number.isFinite(v) ? null : isDateHead(head) && v > 30_000 && v < 80_000 ? day(v) : Math.round(v * 100) / 100;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v).trim() || null;
}

/** "Hammer_Zepto_Account_Reco_Oct-Dec-2026.xlsx" with the prefix "Hammer_" is Zepto's. */
export function recoPlatform(prefix: string, name: string): string | null {
  if (!name.toLowerCase().startsWith(prefix.toLowerCase()) || !/\.xlsx?$/i.test(name)) return null;
  const m = /^(.+?)_Account[\s_-]*Reco/i.exec(name.slice(prefix.length));
  return m ? m[1].replace(/_/g, ' ').trim() : null;
}

/** The Summary sheet as its numbered sections ("1. Headline figures" ...), each row kept as it is written. */
export function summarySections(rows: unknown[][]): RecoSection[] {
  const out: RecoSection[] = [];
  for (const raw of rows.slice(2)) {
    const r = Array.isArray(raw) ? raw : [];
    const cells = r.map((v) => cell(v)); while (cells.length && cells[cells.length - 1] == null) cells.pop();
    if (!cells.length) continue;
    const first = String(r[0] ?? ''), only = cells.length === 1;
    if (only && /^\d+\.\s/.test(first.trim())) { out.push({ title: first.trim(), rows: [] }); continue; }
    const sec = out[out.length - 1] ?? out[out.push({ title: '', rows: [] }) - 1];
    const rest = cells.slice(1).filter((c) => c != null);
    const kind = only ? (first.trim().length > 60 ? 'note' : 'head') : rest.length > 1 && rest.every((c) => typeof c === 'string') ? 'head' : /^\s{2,}/.test(first) ? 'sub' : 'row';
    sec.rows.push({ cells, kind });
  }
  return out.filter((s) => s.rows.length);
}

const TILES: [RegExp, string][] = [[/^invoiced value/i, 'Invoiced'], [/^grn value for these/i, 'GRN value of these invoices'], [/^net payments received/i, 'Payments received'], [/^5% hold withheld/i, '5% hold withheld'], [/^ledger balance/i, 'Balance payable to the brand']];
const TABLES: { sheet: RegExp; key: string; title: string; hint: string; show: string[]; filter: string; sort: string }[] = [
  { sheet: /^invoice/i, key: 'inv', title: 'Invoice by invoice', hint: 'Each invoice with its PO, GRN and payment', show: ['Invoice No', 'PO No', 'Invoice Booked Date', 'Portal Status', 'Invoice Amount', 'GRN Date', 'GRN ASN Qty', 'GRN Qty', 'Short Qty', 'GRN Value', 'Qty DN Amount', 'Payment Date', '5% Hold withheld in payment', 'Net Paid (', 'Reco Status'], filter: 'Reco Status', sort: 'Invoice Booked Date' },
  { sheet: /^po/i, key: 'po', title: 'PO by PO', hint: 'Each PO with what was received, invoiced and paid', show: ['PO No', 'PO Date', 'PO Status', 'Delivery Location', 'PO Qty', 'PO Line Value', 'GRN Date', 'GRN Qty (GRN', 'Fill Rate', 'Invoice No', 'Invoice Amount', 'Net Paid', 'State'], filter: 'State', sort: 'PO Date' },
  { sheet: /^payment/i, key: 'pay', title: 'Payments received', hint: 'Each payment and the invoice it settles', show: ['Payment Ref', 'Paid On', 'Invoice No', 'Type', 'Payment Gross', '5% Hold withheld', 'Net Paid', 'Qty DN deducted'], filter: 'Type', sort: 'Paid On' },
  { sheet: /^deduction/i, key: 'ded', title: 'Debit and credit notes', hint: 'Deductions the platform posted, and whether they were recovered', show: ['Document No', 'External', 'Category', 'Debit Amount', 'Credit Amount', 'Posted On', 'Linked Invoice', 'PO No', 'Status'], filter: 'Category', sort: 'Posted On' },
  { sheet: /^exception/i, key: 'exc', title: 'Exceptions to follow up', hint: 'Every line that does not tie, largest first', show: [], filter: 'Exception Type', sort: '' },
];

/** One platform's workbook as what the page shows. Null when it has none of the sheets this reads. */
export function readReco(platform: string, book: RecoBook): Reco | null {
  const sheet = (test: RegExp) => book.sheets.find((s) => test.test(s.name.trim()));
  const summary = sheet(/^summary/i), sections = summary ? summarySections(summary.rows) : [];
  const tables: RecoTable[] = [];
  for (const t of TABLES) {
    const s = sheet(t.sheet); if (!s || s.rows.length < 2) continue;
    const head = (s.rows[0] ?? []).map(text), at = (want: string) => head.findIndex((h) => h.toLowerCase().startsWith(want.toLowerCase()));
    const rows = s.rows.slice(1).filter((r) => Array.isArray(r) && r.some((v) => v != null && v !== '')).map((r) => head.map((h, i) => cell(r[i], h)));
    const show = t.show.length ? [...new Set(t.show.map(at).filter((i) => i >= 0))] : head.map((_, i) => i);
    tables.push({ key: t.key, title: t.title, hint: t.hint, head, rows, show: show.length ? show : head.map((_, i) => i), filter: at(t.filter), sort: t.sort ? at(t.sort) : -1 });
  }
  if (!sections.length && !tables.length) return null;
  const tiles: Reco['tiles'] = [];
  for (const [test, label] of TILES) for (const s of sections) {
    const r = s.rows.find((x) => x.kind === 'row' && typeof x.cells[0] === 'string' && test.test(x.cells[0]) && typeof x.cells[1] === 'number');
    if (r) { tiles.push({ label, value: r.cells[1] as number, note: typeof r.cells[2] === 'string' ? r.cells[2] : '' }); break; }
  }
  const notes = (sheet(/^notes/i)?.rows ?? []).slice(1).map((r) => [text(r?.[0]), text(r?.[1])] as [string, string]).filter((n) => n[0] && n[1]);
  return { platform, title: text(summary?.rows[0]?.[0]) || `${platform} account reconciliation`, about: text(summary?.rows[1]?.[0]), file: book.name, saved: book.modifiedTime, tiles, sections, tables, notes };
}

/** The newest workbook of each platform, in name order. */
export function recosOf(prefix: string, books: RecoBook[]): Reco[] {
  const out = new Map<string, Reco>();
  for (const b of [...books].sort((a, z) => z.modifiedTime.localeCompare(a.modifiedTime))) {
    const platform = recoPlatform(prefix, b.name);
    if (!platform || out.has(platform)) continue;
    const r = readReco(platform, b); if (r) out.set(platform, r);
  }
  return [...out.values()].sort((a, z) => a.platform.localeCompare(z.platform));
}
