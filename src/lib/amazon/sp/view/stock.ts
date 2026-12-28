// Stock at Amazon against how fast it sells, and what Amazon lost, damaged and paid back. Pure: no database.

const r2 = (n: number) => Math.round(n * 100) / 100;

export const LOW_DAYS = 14;   // under two weeks of stock: time to send more
export const HIGH_DAYS = 90;  // over three months: money sitting in a warehouse

export type StockState = 'out' | 'low' | 'ok' | 'high' | 'idle';
export const STOCK_STATES: Record<StockState, string> = { out: 'Out of stock', low: 'Running low', ok: 'Enough', high: 'Over 3 months of stock', idle: 'No sales in these days' };

export interface StockIn { sku: string; asin: string | null; fulfillable: number; unsellable: number; reserved: number; inbound: number }
export interface ListingIn { sku: string; asin: string | null; name: string | null; mfnQty: number | null; fba: boolean }
export interface StockLine {
  key: string; asin: string | null; skus: string[]; name: string | null; place: 'Amazon' | 'Self-shipped';
  sellable: number; inbound: number; reserved: number; unsellable: number; sold: number; perDay: number; daysLeft: number | null; state: StockState; value: number | null;
}
export interface StockSummary {
  lines: StockLine[]; sellable: number; inbound: number; reserved: number; unsellable: number; own: number;
  out: number; low: number; high: number; value: number | null; unitsWithCost: number;
}

/**
 * One line per product: the newest stock count, the units sold in the period and how many days the stock lasts at that
 * pace. A product Amazon holds is judged on its stock at Amazon; one the seller ships is judged on the quantity listed.
 * `sold` is units by ASIN over `days` days that have numbers.
 */
export function stockOf(stock: StockIn[], listings: ListingIn[], sold: Map<string, number>, days: number, costs: Map<string, number> = new Map()): StockSummary {
  const lines = new Map<string, StockLine & { cost: number; costed: number }>();
  const blank = (key: string, asin: string | null, place: StockLine['place']) => ({ key, asin, skus: [] as string[], name: null as string | null, place, sellable: 0, inbound: 0, reserved: 0, unsellable: 0, sold: 0, perDay: 0, daysLeft: null as number | null, state: 'ok' as StockState, value: null as number | null, cost: 0, costed: 0 });
  const names = new Map<string, string>();
  for (const l of listings) if (l.name) { names.set(l.sku, l.name); if (l.asin && !names.has(l.asin)) names.set(l.asin, l.name); }

  for (const s of stock) {
    const key = s.asin ?? s.sku, e = lines.get(key) ?? blank(key, s.asin, 'Amazon');
    e.sellable += s.fulfillable; e.inbound += s.inbound; e.reserved += s.reserved; e.unsellable += s.unsellable;
    if (!e.skus.includes(s.sku)) e.skus.push(s.sku);
    const c = costs.get(s.sku);
    if (c != null) { e.cost += c * s.fulfillable; e.costed += s.fulfillable; }
    lines.set(key, e);
  }
  // products with no stock at Amazon: an FBA listing that sold is out of stock; a self-shipped one shows its listed quantity
  for (const l of listings) {
    const key = l.asin ?? l.sku;
    if (lines.has(key) && lines.get(key)!.place === 'Amazon') continue;
    if (l.fba && !(sold.get(key) ?? 0)) continue;
    const e = lines.get(key) ?? blank(key, l.asin, l.fba ? 'Amazon' : 'Self-shipped');
    if (!l.fba) e.sellable += l.mfnQty ?? 0;
    if (!e.skus.includes(l.sku)) e.skus.push(l.sku);
    lines.set(key, e);
  }

  const span = Math.max(days, 1);
  let value = 0, unitsWithCost = 0;
  const out: StockLine[] = [...lines.values()].map(({ cost, costed, ...e }) => {
    const units = sold.get(e.key) ?? 0, perDay = units / span, daysLeft = perDay > 0 ? Math.floor(e.sellable / perDay) : null;
    const state: StockState = perDay > 0 ? (e.sellable <= 0 ? 'out' : daysLeft! < LOW_DAYS ? 'low' : daysLeft! > HIGH_DAYS ? 'high' : 'ok') : 'idle';
    if (e.place === 'Amazon') { value += cost; unitsWithCost += costed; }
    return { ...e, name: names.get(e.key) ?? names.get(e.skus[0] ?? '') ?? null, sold: units, perDay: r2(perDay), daysLeft, state, value: costed > 0 && costed === e.sellable ? r2(cost) : null };
  }).filter((l) => l.sellable || l.inbound || l.reserved || l.unsellable || l.sold);
  const rank: Record<StockState, number> = { out: 0, low: 1, ok: 2, high: 3, idle: 4 };
  out.sort((a, b) => rank[a.state] - rank[b.state] || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || b.sold - a.sold);

  const at = out.filter((l) => l.place === 'Amazon'), add = (f: (l: StockLine) => number, list = at) => list.reduce((s, l) => s + f(l), 0);
  return {
    lines: out, sellable: add((l) => l.sellable), inbound: add((l) => l.inbound), reserved: add((l) => l.reserved), unsellable: add((l) => l.unsellable),
    own: add((l) => l.sellable, out.filter((l) => l.place === 'Self-shipped')),
    out: out.filter((l) => l.state === 'out').length, low: out.filter((l) => l.state === 'low').length, high: out.filter((l) => l.state === 'high').length,
    value: unitsWithCost > 0 ? r2(value) : null, unitsWithCost,
  };
}

// ── Reimbursements ────────────────────────────────────────────────────────────

const WHY: [RegExp, string][] = [
  // in a payout REVERSAL_REIMBURSEMENT is money in (a refund Amazon made good); the list's Reimbursement_Reversal and a clawback are money out
  [/^reversal reimbursement/, 'Customer refunded, item not returned in sellable condition'],
  [/revers|clawback/, 'Reimbursement taken back by Amazon'],
  [/lost.*inbound|inbound.*(lost|missing)|missing from inbound/, 'Lost on the way into Amazon'],
  [/lost.*(outbound|carrier)|(outbound|carrier).*lost|lost packages/, 'Lost in delivery to a customer'],
  [/damage.*(outbound|carrier|inbound)|(outbound|carrier|inbound).*damage/, 'Damaged in transit'],
  [/lost/, "Lost in Amazon's warehouse"], [/damage/, "Damaged in Amazon's warehouse"],
  [/free replacement/, 'Replacement sent to a customer'],
  [/customer ?return|return|refund/, 'Customer refunded, item not returned in sellable condition'],
  [/customer ?service/, 'Customer service issue'], [/fee|incorrect|overcharge/, 'Fee corrected'], [/remov|dispos/, 'Removal or disposal order'],
];
/** Amazon's reimbursement codes in plain words: WAREHOUSE_LOST and Lost_Warehouse → Lost in Amazon's warehouse. */
export function plainWhy(raw: string | null | undefined): string {
  const s = (raw ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  if (!s || s === 'other') return 'Other';
  return WHY.find(([re]) => re.test(s))?.[1] ?? s[0].toUpperCase() + s.slice(1);
}
const inWarehouse = (reason: string) => /warehouse/i.test(reason) && /^(Lost|Damaged)/.test(reason);

export interface PaidLine { sku: string | null; description: string; amount: number }
export interface CaseIn { date: string; reimbursementId: string; caseId: string | null; orderId: string | null; reason: string | null; sku: string | null; asin: string | null; amount: number; qtyCash: number; qtyStock: number; qty: number }
/** A case the Backbone team raised with Amazon, by the case number Amazon gave. */
export interface RaisedCase { subject: string | null; by: string | null }
export interface CaseLine extends Omit<CaseIn, 'reason'> { reason: string; /** Set when this reimbursement came from a claim: it carries Amazon's case number. The subject and name are filled when that case is logged in Desk. */ won: RaisedCase | null }
/** Case numbers are compared by their digits, so "Case 150-1234" and "1501234" are the same case. */
export const caseKey = (raw: string | null | undefined) => (raw ?? '').replace(/\D+/g, '');
export interface LedgerIn { month: string; sku: string; asin: string | null; lost: number; found: number; damaged: number; disposed: number }
export interface MissingLine { sku: string; asin: string | null; lost: number; found: number; damaged: number; settled: number; open: number }
export interface ReimburseSummary {
  /** Money in the payout statements of the period: what actually reached the bank, by reason. */
  paid: number; paidBy: { name: string; amount: number }[];
  /** Amazon's own list of reimbursements approved in the period. */
  cases: CaseLine[]; approved: number; unitsCash: number; unitsStock: number;
  /** Of those, the ones approved on a claim raised with Amazon (not paid by Amazon by itself). */
  won: { count: number; amount: number; units: number }; byReason: { name: string; amount: number; qty: number }[];
  /** Units by whole calendar month: lost or damaged at Amazon, against found again and paid for or replaced. */
  missing: MissingLine[]; lost: number; found: number; damaged: number; settled: number; open: number;
  /** Units that went missing, product by product: lost and not found again, plus damaged. `open` is this less `settled`. */
  gone: number;
}

/**
 * `cases` are the reimbursements approved in the period; `settling` are all those approved since the first ledger
 * month, used only to see which lost or damaged units Amazon has already made good.
 */
export function reimburseOf(paid: PaidLine[], cases: CaseIn[], ledger: LedgerIn[], settling: CaseIn[] = cases, raised: Map<string, RaisedCase> = new Map()): ReimburseSummary {
  const group = <T,>(rows: T[], key: (r: T) => string, amount: (r: T) => number, qty: (r: T) => number = () => 0) => {
    const m = new Map<string, { name: string; amount: number; qty: number }>();
    for (const r of rows) { const name = key(r), e = m.get(name) ?? { name, amount: 0, qty: 0 }; e.amount += amount(r); e.qty += qty(r); m.set(name, e); }
    return [...m.values()].map((e) => ({ ...e, amount: r2(e.amount) })).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  };
  const lines: CaseLine[] = cases.map((c) => ({ ...c, reason: plainWhy(c.reason), won: caseKey(c.caseId).length >= 6 ? raised.get(caseKey(c.caseId)) ?? { subject: null, by: null } : null })).sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);

  const made = new Map<string, number>();
  for (const c of settling) if (c.sku && inWarehouse(plainWhy(c.reason))) made.set(c.sku, (made.get(c.sku) ?? 0) + (c.qty || c.qtyCash + c.qtyStock));
  const bySku = new Map<string, MissingLine>();
  for (const l of ledger) {
    const e = bySku.get(l.sku) ?? { sku: l.sku, asin: l.asin, lost: 0, found: 0, damaged: 0, settled: 0, open: 0 };
    e.lost += l.lost; e.found += l.found; e.damaged += l.damaged;
    bySku.set(l.sku, e);
  }
  const missing = [...bySku.values()].map((e) => {
    const gone = Math.max(e.lost - e.found, 0) + e.damaged, settled = Math.min(made.get(e.sku) ?? 0, gone);
    return { ...e, settled, open: gone - settled };
  }).filter((e) => e.lost || e.found || e.damaged).sort((a, b) => b.open - a.open || b.lost + b.damaged - (a.lost + a.damaged));
  const total = (f: (m: MissingLine) => number) => missing.reduce((s, m) => s + f(m), 0);

  return {
    paid: r2(paid.reduce((s, p) => s + p.amount, 0)), paidBy: group(paid, (p) => plainWhy(p.description), (p) => p.amount).map(({ name, amount }) => ({ name, amount })),
    cases: lines, approved: r2(lines.reduce((s, c) => s + c.amount, 0)), unitsCash: lines.reduce((s, c) => s + c.qtyCash, 0), unitsStock: lines.reduce((s, c) => s + c.qtyStock, 0),
    won: { count: lines.filter((c) => c.won).length, amount: r2(lines.reduce((t, c) => t + (c.won ? c.amount : 0), 0)), units: lines.reduce((t, c) => t + (c.won ? c.qty || c.qtyCash + c.qtyStock : 0), 0) },
    byReason: group(lines, (c) => c.reason, (c) => c.amount, (c) => c.qty || c.qtyCash + c.qtyStock),
    missing, lost: total((m) => m.lost), found: total((m) => m.found), damaged: total((m) => m.damaged), settled: total((m) => m.settled), open: total((m) => m.open), gone: total((m) => m.settled + m.open),
  };
}
