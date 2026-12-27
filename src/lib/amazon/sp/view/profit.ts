// Profit from Amazon's own payout statements. Every line of a statement falls in exactly one bucket, so the buckets
// always add back to what Amazon paid. Pure: no database.

export type Bucket = 'sales' | 'shipping' | 'promotions' | 'refunds' | 'reimbursements' | 'selling' | 'fulfilment' | 'delivery' | 'storage' | 'ads' | 'other' | 'tax' | 'balance';

export const BUCKETS: Record<Bucket, { label: string; about: string; group: 'income' | 'charges' | 'outside' }> = {
  sales: { label: 'Product sales', about: 'What customers paid for the products, before tax', group: 'income' },
  shipping: { label: 'Shipping charged to customers', about: 'Delivery and gift-wrap charges customers paid', group: 'income' },
  promotions: { label: 'Promotions and discounts', about: 'Coupons, deals and free-shipping discounts you funded', group: 'income' },
  refunds: { label: 'Refunds to customers', about: 'Product price returned to customers', group: 'income' },
  reimbursements: { label: 'Reimbursements from Amazon', about: 'Paid by Amazon for lost or damaged stock', group: 'income' },
  selling: { label: 'Selling fees', about: 'Referral commission and closing fees, with the GST on them', group: 'charges' },
  fulfilment: { label: 'FBA fees', about: 'Pick, pack and weight handling by Amazon, with GST', group: 'charges' },
  delivery: { label: 'Delivery charges', about: 'Easy Ship and other courier charges, with GST', group: 'charges' },
  storage: { label: 'Storage and removals', about: 'Warehouse storage, removal and disposal fees', group: 'charges' },
  ads: { label: 'Advertising', about: 'Amazon Ads spend taken from the payout', group: 'charges' },
  other: { label: 'Other charges and credits', about: 'Anything Amazon did not put under the heads above', group: 'charges' },
  tax: { label: 'Tax collected and withheld', about: 'GST collected from customers, and TCS / TDS Amazon held back or gave back', group: 'outside' },
  balance: { label: 'Balance carried between payouts', about: 'An amount owed from an earlier payout, settled in this one', group: 'outside' },
};
export const INCOME: Bucket[] = ['sales', 'shipping', 'promotions', 'refunds', 'reimbursements'];
export const CHARGES: Bucket[] = ['selling', 'fulfilment', 'delivery', 'storage', 'ads', 'other'];

export interface PayLine { sku: string | null; txType: string; amountType: string; description: string; amount: number; qty: number }

const isFeeTax = (d: string) => /\b(igst|cgst|sgst|utgst)\b|tax on fee/i.test(d);

/** Which head a payout line belongs under. GST charged on a fee stays with that fee; tax on the sale itself is set apart. */
export function bucketOf(l: Pick<PayLine, 'txType' | 'amountType' | 'description'>): Bucket {
  const at = l.amountType.toLowerCase(), d = l.description.toLowerCase(), tt = l.txType.toLowerCase(), all = `${tt} ${at} ${d}`;
  if (/^item(tcs|tds|withheldtax)$/.test(at) || /\btcs\b|\btds\b|facilitatortax/.test(all)) return 'tax';
  if ((at === 'itemprice' || at === 'promotion') && /tax/.test(d)) return 'tax';
  if (/payable to amazon|debt adjustment|previous reserve|current reserve|transfer of funds/.test(all)) return 'balance';
  if (/advertis|sponsored/.test(all)) return 'ads';
  if (/reimburs|clawback|free_replacement|warehouse_(damage|lost)|lost packages|missing_from_inbound/.test(all)) return 'reimbursements';
  if (at === 'itemprice') return /principal/.test(d) ? (tt === 'refund' ? 'refunds' : 'sales') : (tt === 'refund' ? 'refunds' : 'shipping');
  if (at === 'promotion' || /promo|coupon|lightning deal|\bdeal fee/.test(all)) return 'promotions';
  if (/storage|removal|disposal|\bawd\b|inbound|long.?term/.test(all)) return 'storage';
  if (/easy ship|mfnpostage|postage|shipping ?chargeback|shippinghb|courier|delivery services/.test(all)) return 'delivery';
  if (/fba|pick ?& ?pack|weight handling|fulfil?lment/.test(all)) return 'fulfilment';
  if (/commission|closing fee|referral|variable closing|refund commission|refundcommission|cancellation ?charge|subscription/.test(all)) return 'selling';
  return 'other';
}

export interface ProductProfit { sku: string; units: number; sales: number; charges: number; refunds: number; net: number; cost: number | null; costOfGoods: number | null; profit: number | null; margin: number | null }
export interface ProfitSummary {
  buckets: Record<Bucket, number>; income: number; charges: number; net: number; tax: number; balance: number; paidOut: number;
  unitsSold: number; costOfGoods: number; unitsWithCost: number; profit: number | null; margin: number | null;
  /** Charges with no product on them (ads, storage, courier): in the summary, not in any product's row. */
  shared: number;
  products: ProductProfit[];
  /** The GST Amazon charged on its fees, already inside the fee heads: shown so it can be claimed back. */
  gstOnFees: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Adds a period's payout lines up. `costs` is the cost of one unit by SKU. Profit is given only when every unit sold has
 * a cost; until then the page shows what is left after Amazon and asks for the missing costs.
 */
export function profitOf(lines: PayLine[], costs: Map<string, number>): ProfitSummary {
  const buckets = Object.fromEntries(Object.keys(BUCKETS).map((k) => [k, 0])) as Record<Bucket, number>;
  const bySku = new Map<string, { units: number; sales: number; charges: number; refunds: number; net: number }>();
  let shared = 0, gstOnFees = 0;
  for (const l of lines) {
    const b = bucketOf(l);
    buckets[b] += l.amount;
    if (BUCKETS[b].group === 'outside') continue;
    if (BUCKETS[b].group === 'charges' && isFeeTax(l.description)) gstOnFees += l.amount;
    if (!l.sku) { shared += l.amount; continue; }
    const p = bySku.get(l.sku) ?? { units: 0, sales: 0, charges: 0, refunds: 0, net: 0 };
    if (b === 'sales') { p.sales += l.amount; p.units += l.qty; }
    else if (b === 'refunds') p.refunds += l.amount;
    else p.charges += l.amount;
    p.net += l.amount;
    bySku.set(l.sku, p);
  }
  for (const k of Object.keys(buckets) as Bucket[]) buckets[k] = r2(buckets[k]);
  const income = r2(INCOME.reduce((s, b) => s + buckets[b], 0)), charges = r2(CHARGES.reduce((s, b) => s + buckets[b], 0)), net = r2(income + charges);

  let unitsSold = 0, unitsWithCost = 0, costOfGoods = 0;
  const products: ProductProfit[] = [...bySku.entries()].map(([sku, p]) => {
    const cost = costs.get(sku) ?? null, cogs = cost == null ? null : r2(cost * p.units), profit = cogs == null ? null : r2(p.net - cogs);
    unitsSold += p.units;
    if (cogs != null) { unitsWithCost += p.units; costOfGoods += cogs; }
    return { sku, units: p.units, sales: r2(p.sales), charges: r2(p.charges), refunds: r2(p.refunds), net: r2(p.net), cost, costOfGoods: cogs, profit, margin: profit != null && p.sales > 0 ? r2((profit / p.sales) * 100) : null };
  }).sort((a, b) => b.sales - a.sales || b.net - a.net);
  costOfGoods = r2(costOfGoods);
  const complete = unitsSold > 0 && unitsWithCost === unitsSold, profit = complete ? r2(net - costOfGoods) : null;
  return {
    buckets, income, charges, net, tax: buckets.tax, balance: buckets.balance, paidOut: r2(net + buckets.tax + buckets.balance), unitsSold, costOfGoods, unitsWithCost, profit,
    margin: profit != null && buckets.sales > 0 ? r2((profit / buckets.sales) * 100) : null, shared: r2(shared), products, gstOnFees: r2(gstOnFees),
  };
}

/** A cost typed by a person: "1,250.50" → 1250.5; empty clears it; anything else is refused. */
export function readCost(raw: unknown): { ok: true; value: number | null } | { ok: false } {
  if (raw == null || (typeof raw === 'string' && raw.trim() === '')) return { ok: true, value: null };
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,\s₹$]/g, ''));
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return { ok: false };
  return { ok: true, value: Math.round(n * 100) / 100 };
}
