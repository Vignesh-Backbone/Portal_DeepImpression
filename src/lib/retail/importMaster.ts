/**
 * Reads the "RK World Internal Master" workbook (the base format Vineeth gave on 18 Dec 2026) into brands and products.
 *   "Brand settings": row 3 headings, one brand a row from row 4 (Brand, Legal entity, RK margin, Backbone commission %,
 *                     Commission base, IXD per unit, Default GST, Default units, Source file, RK master margin).
 *   "Internal Master": row 3 headings, one product a row from row 4 until "Totals" (Brand, Category, Product name,
 *                     ASIN, SKU, MRP, Selling price, Units, GST rate, ...). Only the inputs are read; Desk works out the rest.
 * Columns are found by their heading, so an added or moved column does not break it. No network, no database.
 */
export type Grid = unknown[][];

export interface ImportedBrand {
  name: string; legalName: string | null; rkMargin: number; commissionPct: number; commissionBase: 'EX' | 'INCL';
  ixdPerUnit: number; defaultGst: number; partnerMasterMargin: number | null;
}
export interface ImportedProduct {
  brand: string; category: string | null; name: string | null; asin: string | null; sku: string; mrp: number | null; sellingPrice: number; gstRate: number | null;
}

const text = (v: unknown) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const num = (v: unknown) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = text(v).replace(/[₹,%\s]|Rs\.?/gi, '');
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return text(v).includes('%') ? n / 100 : n;
};
/** 35 and 0.35 both mean 35%. */
const pct = (v: unknown) => { const n = num(v); return n == null ? null : n > 1 ? n / 100 : n; };

function headerRow(g: Grid, must: string): { row: number; col: (re: RegExp) => number } {
  const row = g.findIndex((r) => (r ?? []).some((c) => text(c).toLowerCase() === must));
  if (row < 0) throw new Error(`Could not find the "${must}" heading.`);
  const heads = (g[row] ?? []).map((c) => text(c).toLowerCase());
  return { row, col: (re) => heads.findIndex((h) => re.test(h)) };
}

export function readBrandSettings(g: Grid): ImportedBrand[] {
  const { row, col } = headerRow(g, 'brand');
  const c = {
    name: col(/^brand$/), legal: col(/legal/), margin: col(/margin \(on sp\)|^rk world margin/), comm: col(/commission %/), base: col(/commission base/),
    ixd: col(/ixd/), gst: col(/default gst/), master: col(/master margin/),
  };
  if (c.name < 0 || c.margin < 0 || c.comm < 0) throw new Error('Brand settings needs Brand, RK World margin and Backbone commission % columns.');
  const out: ImportedBrand[] = [];
  for (const r of g.slice(row + 1)) {
    const name = text(r?.[c.name]);
    const margin = pct(r?.[c.margin]), comm = pct(r?.[c.comm]);
    if (!name || name.toLowerCase().startsWith('note') || margin == null || comm == null) continue;
    out.push({
      name, legalName: c.legal >= 0 ? text(r?.[c.legal]) || null : null, rkMargin: margin, commissionPct: comm,
      commissionBase: /incl/i.test(text(r?.[c.base])) ? 'INCL' : 'EX', ixdPerUnit: (c.ixd >= 0 ? num(r?.[c.ixd]) : null) ?? 5,
      defaultGst: (c.gst >= 0 ? pct(r?.[c.gst]) : null) ?? 0.18, partnerMasterMargin: c.master >= 0 ? pct(r?.[c.master]) : null,
    });
  }
  return out;
}

export function readProducts(g: Grid): { products: ImportedProduct[]; skipped: string[] } {
  const { row, col } = headerRow(g, 'brand');
  const c = { brand: col(/^brand$/), cat: col(/^category/), name: col(/^product name/), asin: col(/^asin/), sku: col(/^sku/), mrp: col(/^mrp/), sp: col(/^selling price/), gst: col(/^gst rate/) };
  if (c.brand < 0 || c.sku < 0 || c.sp < 0) throw new Error('The product sheet needs Brand, SKU and Selling price columns.');
  const products: ImportedProduct[] = [], skipped: string[] = [];
  for (const r of g.slice(row + 1)) {
    const brand = text(r?.[c.brand]);
    if (!brand) continue;
    if (/^totals?$/i.test(brand)) break;
    const sku = text(r?.[c.sku]), sp = num(r?.[c.sp]);
    if (!sku || sp == null || sp <= 0) { skipped.push(`${brand} ${sku || '(no SKU)'}: ${!sku ? 'no SKU' : 'no selling price'}`); continue; }
    const asin = c.asin >= 0 ? text(r?.[c.asin]).toUpperCase() : '';
    products.push({
      brand, sku, sellingPrice: sp, asin: asin || null, category: c.cat >= 0 ? text(r?.[c.cat]) || null : null,
      name: c.name >= 0 ? text(r?.[c.name]) || null : null, mrp: c.mrp >= 0 ? num(r?.[c.mrp]) : null, gstRate: c.gst >= 0 ? pct(r?.[c.gst]) : null,
    });
  }
  return { products, skipped };
}

/** Picks the sheets by name: "Brand settings" and the master (any sheet with "master" in its name, not the excluded one). */
export function readWorkbook(sheets: Record<string, Grid>) {
  const names = Object.keys(sheets);
  const settings = names.find((n) => /brand settings/i.test(n));
  const master = names.find((n) => /master/i.test(n) && !/exclud|below/i.test(n));
  if (!settings) throw new Error('The file has no "Brand settings" sheet.');
  if (!master) throw new Error('The file has no master sheet (like "Internal Master").');
  const brands = readBrandSettings(sheets[settings]);
  const { products, skipped } = readProducts(sheets[master]);
  const known = new Set(brands.map((b) => b.name.toLowerCase()));
  const orphans = [...new Set(products.filter((p) => !known.has(p.brand.toLowerCase())).map((p) => p.brand))];
  if (orphans.length) throw new Error(`These brands have products but no row on Brand settings: ${orphans.join(', ')}.`);
  return { brands, products, skipped };
}
