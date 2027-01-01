/** The price and cost master, read and save side: every brand a person may see, with its SKUs, their figures in force in a month and that month's P&L. */
import { prisma } from '@/lib/prisma';
import { canSee, type Scope } from '@/lib/commandCentreScope';
import { loadCommandCentre, loadLines } from '@/lib/commandCentreDrive';
import { istDayKey } from '@/lib/recurringSchedule';
import { RETIRED_BRANDS } from '@/lib/kamHome';
import { monthBefore, skuKey } from '@/lib/planning';
import { feeRates, mapped, taxShares } from '@/lib/amazon/sp/brandFeed';
import { FIELDS, inForce, isMonth, kindOf, pnlLine, priceId, priceKey, soldIn, totalOf, type Field, type PriceRow } from '@/lib/skuMaster';

const GST = [0, 3, 5, 12, 18, 28];
const r1 = (n: number) => Math.round(n * 10) / 10;
const shift = (d: string, by: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + by); return x.toISOString().slice(0, 10); };

type Known = Pick<PriceRow, 'code' | 'product' | Field>;
/**
 * What Desk already knows for the Amazon seller accounts it reads: the ASIN, the listed price, the cost typed on the
 * Amazon page, and from the payout statements of the last 90 days the GST rate and what Amazon charged as a share of the price.
 */
async function fromAmazon(today: string, only: (slug: string) => boolean): Promise<Map<string, Known>> {
  const out = new Map<string, Known>();
  for (const c of await mapped(new Date())) {
    if (c.vendor || !only(c.slug)) continue;
    const [products, paid, costs] = await Promise.all([
      prisma.amazonSpProduct.findMany({ where: { connectionId: c.id }, select: { sku: true, asin: true, name: true, price: true } }),
      prisma.amazonSpSettlementLine.groupBy({ by: ['sku', 'txType', 'amountType', 'description'], where: { connectionId: c.id, date: { gte: shift(today, -90) } }, _sum: { amount: true, qty: true } }),
      prisma.amazonSpCost.findMany({ where: { connectionId: c.id }, orderBy: { updatedAt: 'asc' }, select: { sku: true, cost: true } }),
    ]);
    const pay = paid.map((g) => ({ sku: g.sku, txType: g.txType, amountType: g.amountType, description: g.description, amount: g._sum.amount ?? 0, qty: g._sum.qty ?? 0 }));
    const fees = feeRates(pay), taxes = taxShares(pay), cost = new Map(costs.map((x) => [x.sku, x.cost]));
    for (const p of products) {
      const price = p.price != null && p.price > 0 ? p.price : null, share = c.country === 'US' ? 0 : taxes.bySku.get(p.sku) ?? taxes.all;
      const gst = share == null ? null : r1((share / (1 - share)) * 100), per = fees.perUnit.get(p.sku);
      // what Amazon charged per unit, with the charges that name no product spread over the sales before tax
      const feePct = price != null && per != null ? r1(((per + fees.shared * price * (1 - (share ?? 0))) / price) * 100) : null;
      out.set(priceKey({ brand: c.slug, platform: c.portal, sku: p.sku }), {
        code: p.asin ?? null, product: p.name ?? null, mrp: null, price, gstPct: gst == null ? null : GST.find((g) => Math.abs(g - gst) <= 0.6) ?? gst,
        feePct: feePct != null && feePct <= 100 ? feePct : null, marginPct: null, cogs: cost.get(p.sku) ?? null,
      });
    }
  }
  return out;
}

export async function loadPriceMaster(scope: Scope, askedMonth?: string | null, fresh = false) {
  const today = istDayKey(), thisMonth = today.slice(0, 7), month = isMonth(askedMonth) && askedMonth <= thisMonth ? askedMonth : thisMonth;
  const only = (slug: string) => canSee(scope, slug) && !RETIRED_BRANDS.includes(slug);
  // the month asked for and the one before it: at the start of a month nothing has sold yet, and the SKUs still have to be listed
  const days = Math.ceil((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${monthBefore(month, 1)}-01T00:00:00Z`)) / 864e5) + 1;
  const [lines, cc, amazon] = await Promise.all([
    loadLines(today, Math.max(days, 35), only, fresh), loadCommandCentre(today, false, undefined, only),
    fromAmazon(today, only).catch((e) => { console.error('price master, amazon:', (e as Error).message); return new Map<string, Known>(); }),
  ]);
  const slugs = [...lines.keys()].sort();
  const saved = await prisma.skuPrice.findMany({ where: { brand: { in: slugs }, month: { lte: month } } });
  const byKey = new Map<string, typeof saved>();
  for (const s of saved) { const k = priceKey(s); byKey.set(k, [...(byKey.get(k) ?? []), s]); }

  const brands = slugs.map((slug) => {
    const meta = cc.brands.find((b) => b.slug === slug), mine = lines.get(slug)!;
    const sold = soldIn(mine, month), seen = new Map<string, { platform: string; sku: string; product: string }>();
    for (const l of mine) if (l.units > 0 || l.revenue > 0) seen.set(skuKey(l.platform, l.sku), { platform: l.platform, sku: l.sku, product: l.product });
    for (const [k, rows] of byKey) if (k.startsWith(`${slug}|`)) { const r = rows[0]; if (!seen.has(skuKey(r.platform, r.sku))) seen.set(skuKey(r.platform, r.sku), { platform: r.platform, sku: r.sku, product: r.product ?? '' }); }
    const rows = [...seen.values()].map((s) => {
      const key = priceKey({ brand: slug, ...s }), set = inForce(byKey.get(key) ?? [], month), desk = amazon.get(key);
      const fromDesk: Field[] = [];
      const row: PriceRow = { brand: slug, platform: s.platform, sku: s.sku, code: set?.code ?? desk?.code ?? (/^B0[A-Z0-9]{8}$/.test(s.sku) ? s.sku : null), product: set?.product ?? desk?.product ?? (s.product && s.product !== s.sku ? s.product : null), mrp: null, price: null, gstPct: null, feePct: null, marginPct: null, cogs: null };
      for (const f of FIELDS) { row[f] = set?.[f] ?? null; if (row[f] == null && desk?.[f] != null) { row[f] = desk[f]; fromDesk.push(f); } }
      return { ...row, kind: kindOf(s.platform), fromDesk, since: set?.month ?? null, units: sold.find((x) => skuKey(x.platform, x.sku) === skuKey(s.platform, s.sku))?.units ?? 0 };
    }).sort((a, b) => a.platform.localeCompare(b.platform) || b.units - a.units || a.sku.localeCompare(b.sku));
    const rowOf = new Map(rows.map((r) => [skuKey(r.platform, r.sku), r]));
    const pnl = sold.filter((s) => s.units > 0 || s.adSpend > 0).map((s) => pnlLine(s, rowOf.get(skuKey(s.platform, s.sku)) ?? null)).sort((a, b) => a.platform.localeCompare(b.platform) || (b.sales ?? b.revenue) - (a.sales ?? a.revenue));
    return { slug, name: meta?.name ?? slug, currency: meta?.currency ?? 'INR', lastDate: meta?.lastDate ?? null, rows, pnl, total: totalOf(pnl) };
  }).filter((b) => b.rows.length);
  return { today, month, thisMonth, brands };
}
export type PriceMaster = Awaited<ReturnType<typeof loadPriceMaster>>;
export type PriceBrand = PriceMaster['brands'][number];

/** Saves rows as the figures from `month` on. Rows for brands the person cannot see are left out and counted. */
export async function savePriceRows(scope: Scope, month: string, rows: PriceRow[], byName: string): Promise<{ saved: number; skipped: number }> {
  const mine = rows.filter((r) => canSee(scope, r.brand) && !RETIRED_BRANDS.includes(r.brand));
  for (let i = 0; i < mine.length; i += 25) {
    await Promise.all(mine.slice(i, i + 25).map((r) => {
      const id = priceId(r, month), data = { brand: r.brand, platform: r.platform, sku: r.sku, month, code: r.code, product: r.product, mrp: r.mrp, price: r.price, gstPct: r.gstPct, feePct: r.feePct, marginPct: r.marginPct, cogs: r.cogs, byName: byName.slice(0, 80) };
      return prisma.skuPrice.upsert({ where: { id }, create: { id, ...data }, update: data });
    }));
  }
  return { saved: mine.length, skipped: rows.length - mine.length };
}
