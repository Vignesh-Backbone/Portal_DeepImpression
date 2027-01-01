/** A dashboards-only brand's price list, read and saved (see brandPriceRules.ts for the rules). */
import { prisma } from '@/lib/prisma';
import { MARKET } from '@/lib/marketDashboard';
import { brandBooks, forgetMarketPage } from '@/lib/commandCentreDrive';
import { costId, masterPlatform, priceList, type PriceChange, type PriceRow, type SavedCost } from '@/lib/brandPriceRules';

/** What the brand's files on Drive start with: "Hammer_" for the reports "Hammer_Zepto_...". */
export function brandPrefix(slug: string): string | null {
  const m = Object.hasOwn(MARKET, slug) ? MARKET[slug] : null, first = m?.zepto ?? m?.blinkit;
  return first && first.includes('_') ? `${first.split('_')[0]}_` : null;
}

async function saved(slug: string): Promise<SavedCost[]> {
  const rows = await prisma.brandSkuCost.findMany({ where: { brand: slug } });
  return rows.map((r) => ({ platform: r.platform, sku: r.sku, invoicePrice: r.invoicePrice, cogs: r.cogs, chargePct: r.chargePct, byName: r.byName, updatedAt: r.updatedAt.toISOString() }));
}

/** The invoice prices typed on the dashboard for one platform, by product id. */
export async function enteredPrices(slug: string, platform: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const r of await saved(slug)) if (r.platform.toLowerCase() === platform.toLowerCase() && r.invoicePrice) out.set(r.sku, r.invoicePrice);
  return out;
}

export async function loadPriceList(slug: string): Promise<PriceRow[] | null> {
  const prefix = brandPrefix(slug);
  if (!prefix) return null;
  const books = await brandBooks(prefix, /invoice[\s_-]*price/i), masters: { platform: string; book: (typeof books)[number] }[] = [];
  for (const b of books) { const platform = masterPlatform(prefix, b.name); if (platform && !masters.some((m) => m.platform === platform)) masters.push({ platform, book: b }); }   // newest first: the newest master of a platform counts
  return priceList(masters, await saved(slug));
}

export async function savePrices(slug: string, byName: string, changes: PriceChange[], list: PriceRow[]): Promise<void> {
  const names = new Map(list.map((r) => [`${r.platform}|${r.sku}`, r.product]));
  for (const c of changes) {
    const data = { ...(c.invoicePrice !== undefined ? { invoicePrice: c.invoicePrice } : {}), ...(c.cogs !== undefined ? { cogs: c.cogs } : {}), ...(c.chargePct !== undefined ? { chargePct: c.chargePct } : {}), byName };
    await prisma.brandSkuCost.upsert({ where: { id: costId(slug, c.platform, c.sku) }, update: data, create: { id: costId(slug, c.platform, c.sku), brand: slug, platform: c.platform, sku: c.sku, product: names.get(`${c.platform}|${c.sku}`) ?? null, ...data } });
  }
  forgetMarketPage(slug);   // the next open of the dashboard uses the new prices
}
