/**
 * A dashboards-only brand's prices per product and platform (HAMMER): the invoice price to the platform and the cost
 * of a unit. The list of products comes from the price masters the brand keeps on Drive (<Brand>_<Platform>_Invoice_Price),
 * whose invoice prices were read from the invoices; the brand's team fills what is missing on the dashboard itself
 * (Vineeth, 1 Jan 2027). A price from the invoices always wins over a typed one. No database here.
 */
export interface MasterBook { name: string; sheets: { name: string; rows: unknown[][] }[] }
export interface SavedCost { platform: string; sku: string; invoicePrice: number | null; cogs: number | null; chargePct?: number | null; byName: string; updatedAt: string }
export interface PriceRow {
  platform: string; sku: string; code: string; product: string; category: string; mrp: number | null; units: number | null;
  /** from the invoices (the master file): cannot be changed on the dashboard */ filePrice: number | null;
  /** typed on the dashboard */ enteredPrice: number | null;
  /** typed on the dashboard, else the master file's */ cogs: number | null;
  /** this product's own platform charges, % of sales before GST; null = the platform's rate */ chargePct: number | null;
  by: string | null; at: string | null;
}

const text = (v: unknown) => String(v ?? '').trim();
const digits = (v: unknown) => text(v).replace(/\.0+$/, '');
const amount = (v: unknown) => { const n = Number(text(v).replace(/[₹,\s]|rs\.?/gi, '')); return Number.isFinite(n) && n > 0 ? n : null; };
export const costId = (brand: string, platform: string, sku: string) => `${brand}|${platform}|${sku}`.toLowerCase();

/** "Hammer_Zepto_Invoice_Price.xlsx" with the prefix "Hammer_" is the master for Zepto. */
export function masterPlatform(prefix: string, name: string): string | null {
  if (!name.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  const m = /^(.+?)_Invoice[\s_-]*Price/i.exec(name.slice(prefix.length));
  return m ? m[1].replace(/_/g, ' ').trim() : null;
}

/** A master's first sheet as products. The product's id is the one the dashboard shows: Blinkit's item id, else the EAN, else the platform's code. */
export function masterRows(platform: string, book: MasterBook): Omit<PriceRow, 'enteredPrice' | 'chargePct' | 'by' | 'at'>[] {
  const rows = book.sheets[0]?.rows ?? [], head = (rows[0] ?? []).map((h) => text(h).toLowerCase());
  const col = (test: (h: string) => boolean) => head.findIndex(test);
  const c = { item: col((h) => h === 'item id'), ean: col((h) => h === 'ean' || h === 'upc / ean' || h === 'upc'), code: col((h) => h === 'sku code' || h === 'sku number'), name: col((h) => h === 'sku name' || h === 'product name'),
    cat: col((h) => h === 'category'), mrp: col((h) => h === 'mrp'), units: col((h) => h.startsWith('units sold')), price: col((h) => /invoice/.test(h) && /price|rate|value|amount/.test(h)), cogs: col((h) => h.startsWith('cogs')) };
  const at = (r: unknown[], i: number) => (i >= 0 ? r[i] : null);
  const out: Omit<PriceRow, 'enteredPrice' | 'chargePct' | 'by' | 'at'>[] = [], seen = new Set<string>();
  for (const r of rows.slice(1)) {
    if (!Array.isArray(r)) continue;
    const ean = digits(at(r, c.ean)).replace(/\D/g, ''), code = digits(at(r, c.code)), sku = digits(at(r, c.item)) || ean || code;
    if (!sku || seen.has(sku)) continue;
    seen.add(sku);
    out.push({ platform, sku, code: digits(at(r, c.item)) ? ean : code, product: text(at(r, c.name)) || sku, category: text(at(r, c.cat)), mrp: amount(at(r, c.mrp)), units: amount(at(r, c.units)), filePrice: amount(at(r, c.price)), cogs: amount(at(r, c.cogs)) });
  }
  return out;
}

/** The masters and what was typed, as one list: products with no invoice price first, then by units sold. */
export function priceList(masters: { platform: string; book: MasterBook }[], saved: SavedCost[]): PriceRow[] {
  const typed = new Map(saved.map((s) => [`${s.platform}|${s.sku}`.toLowerCase(), s]));
  const out: PriceRow[] = [];
  for (const m of masters) for (const r of masterRows(m.platform, m.book)) {
    const s = typed.get(`${r.platform}|${r.sku}`.toLowerCase());
    out.push({ ...r, enteredPrice: r.filePrice ? null : s?.invoicePrice ?? null, cogs: s?.cogs ?? r.cogs, chargePct: s?.chargePct ?? null, by: s?.byName ?? null, at: s?.updatedAt ?? null });
  }
  const open = (r: PriceRow) => (r.filePrice || r.enteredPrice ? 1 : 0);
  return out.sort((a, b) => a.platform.localeCompare(b.platform) || open(a) - open(b) || (b.units ?? 0) - (a.units ?? 0) || a.product.localeCompare(b.product));
}

export interface PriceChange { platform: string; sku: string; invoicePrice?: number | null; cogs?: number | null; chargePct?: number | null }
/** What was sent to save, checked: only products on the list, sensible amounts, and never an invoice price where the invoices already give one. */
export function cleanChanges(body: unknown, list: PriceRow[]): { ok: PriceChange[]; error: string | null } {
  const items = (body as { items?: unknown })?.items;
  if (!Array.isArray(items) || !items.length) return { ok: [], error: 'Nothing to save.' };
  if (items.length > 500) return { ok: [], error: 'Too many lines at once.' };
  const known = new Map(list.map((r) => [`${r.platform}|${r.sku}`.toLowerCase(), r])), ok: PriceChange[] = [];
  const num = (v: unknown): number | null | undefined | 'bad' => { if (v === undefined) return undefined; if (v === null || v === '') return null; const n = Number(v); return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : 'bad'; };
  for (const it of items) {
    const o = it as { platform?: unknown; sku?: unknown; invoicePrice?: unknown; cogs?: unknown; chargePct?: unknown }, row = known.get(`${text(o.platform)}|${text(o.sku)}`.toLowerCase());
    if (!row) return { ok: [], error: 'One of the products is not on the list. Reload the page and try again.' };
    const price = num(o.invoicePrice), cogs = num(o.cogs);
    if (price === 'bad' || cogs === 'bad') return { ok: [], error: `Enter an amount above 0 for ${row.product}.` };
    if (price !== undefined && row.filePrice) return { ok: [], error: `${row.product} already has an invoice price from the invoices.` };
    // a percentage may be 0 (no charges on this product), unlike a price
    const pct = o.chargePct === undefined ? undefined : o.chargePct === null || o.chargePct === '' ? null : Number(o.chargePct);
    if (typeof pct === 'number' && !(Number.isFinite(pct) && pct >= 0 && pct < 100)) return { ok: [], error: `Enter platform charges between 0 and 100 for ${row.product}.` };
    if (price === undefined && cogs === undefined && pct === undefined) continue;
    ok.push({ platform: row.platform, sku: row.sku, ...(price !== undefined ? { invoicePrice: price } : {}), ...(cogs !== undefined ? { cogs } : {}), ...(pct !== undefined ? { chargePct: pct == null ? null : Math.round(pct * 100) / 100 } : {}) });
  }
  return ok.length ? { ok, error: null } : { ok: [], error: 'Nothing to save.' };
}
