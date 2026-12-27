/**
 * The KAM home page ("My Brands"): everything worked out from the Command Centre figures for the month so far.
 * No database and no Google Drive here, so it can be tested on its own.
 *
 *   plan vs achievement   from the monthly plan sheet each brand has on Drive (Plan_<Brand>_<yyyy-MM>)
 *   anomalies             the latest day against the daily average of the week before
 *   stock health          days of cover per product, where a stock figure exists
 *   ads balance           the balance a KAM typed in, less what was spent since, against the daily ad spend
 */
import { TARGET_ACOS, daysBetween, shiftDay, type Alert, type BrandView, type DayLine, type PlatformView } from '@/lib/commandCentre';

/** Brands the agency no longer works on: kept out of the home page. */
export const RETIRED_BRANDS = ['raretail'];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const nice = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const whole = (v: number) => Math.round(v).toLocaleString('en-IN');
const pc = (v: number) => `${Math.round(v * 100)}%`;

// ── plan vs achievement ──────────────────────────────────────────────────────────────────────────────────────────────

export interface PlanRow { platform: string; qty: number | null; value: number | null; adSpend: number | null; refQty: number; refValue: number }
/** `url` is set when the plan is not a Google Sheet: a plan the brand approved in Planning. */
export interface PlanSheet { id: string; name: string; brand: string; rows: PlanRow[]; url?: string }
export interface PlanLine { platform: string; planValue: number | null; planQty: number | null; value: number; qty: number; lastMonthValue: number }
export type PlanStatus = 'no_sheet' | 'not_entered' | 'ahead' | 'on_track' | 'behind' | 'far_behind';
export interface PlanView {
  status: PlanStatus; sheetUrl: string | null; by: 'value' | 'qty' | null;
  plan: number | null; achieved: number; share: number | null;      // share = achieved / plan
  pace: number;                                                    // how much of the month has gone by, 0 to 1
  projected: number | null; neededPerDay: number | null; daysLeft: number;
  planAdSpend: number | null; adSpend: number; lastMonthValue: number; lines: PlanLine[];
}

/** Minimal CSV reader (quoted cells, doubled quotes, line breaks inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const numOrNull = (v: string | undefined) => { const t = (v ?? '').replace(/[,\s₹]/g, ''); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : null; };

/** The rows of one plan sheet. Columns are found by their names, so extra columns or a new order do not matter. */
export function planRows(csv: string): PlanRow[] {
  const rows = parseCsv(csv);
  const head = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (test: (h: string) => boolean) => head.findIndex(test);
  const iPlatform = col((h) => h === 'platform' || h === 'portal'), iQty = col((h) => h === 'plan qty'), iValue = col((h) => h === 'plan value'), iAd = col((h) => h === 'plan ad spend');
  const iRefQty = col((h) => /qty \(reference\)/.test(h)), iRefValue = col((h) => /value \(reference\)/.test(h));
  if (iPlatform < 0) return [];
  return rows.slice(1).filter((r) => (r[iPlatform] ?? '').trim()).map((r) => ({
    platform: r[iPlatform].trim(), qty: iQty < 0 ? null : numOrNull(r[iQty]), value: iValue < 0 ? null : numOrNull(r[iValue]), adSpend: iAd < 0 ? null : numOrNull(r[iAd]),
    refQty: (iRefQty < 0 ? null : numOrNull(r[iRefQty])) ?? 0, refValue: (iRefValue < 0 ? null : numOrNull(r[iRefValue])) ?? 0,
  }));
}

/** The plan sheet of a brand: "Plan_BSY-NONI_2026-12" belongs to "bsy-noni", "Plan_HoiPolloi_…" to "hoi-polloi". */
export const planSheetFor = (slug: string, sheets: PlanSheet[]) => sheets.find((s) => norm(s.brand) === norm(slug)) ?? null;

const sumOrNull = (vals: (number | null)[]) => (vals.some((v) => v != null) ? vals.reduce<number>((t, v) => t + (v ?? 0), 0) : null);

/** `b` must be built for the month so far. `today` decides how much of the month has gone by. */
export function planFor(b: BrandView, sheet: PlanSheet | null, today: string): PlanView {
  const monthStart = `${today.slice(0, 8)}01`, next = new Date(`${monthStart}T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);
  const daysInMonth = daysBetween(monthStart, next.toISOString().slice(0, 10));
  const upTo = b.platforms.reduce((m, p) => (p.to > m && p.to >= monthStart ? p.to : m), '');   // the latest day of this month with figures
  const done = upTo ? daysBetween(monthStart, upTo) + 1 : 0, pace = done / daysInMonth, daysLeft = daysInMonth - done;
  const achievedValue = b.cur.revenue, achievedQty = b.cur.units;
  const base = { sheetUrl: sheet ? sheet.url ?? `https://docs.google.com/spreadsheets/d/${sheet.id}/edit` : null, pace, daysLeft, adSpend: b.cur.adSpend };
  const names = [...new Set([...(sheet?.rows ?? []).map((r) => r.platform), ...b.platforms.map((p) => p.platform)])];
  const lines: PlanLine[] = names.map((platform) => {
    const rows = (sheet?.rows ?? []).filter((r) => norm(r.platform) === norm(platform)), p = b.platforms.find((x) => norm(x.platform) === norm(platform));
    return { platform, planValue: sumOrNull(rows.map((r) => r.value)), planQty: sumOrNull(rows.map((r) => r.qty)), value: p?.cur.revenue ?? 0, qty: p?.cur.units ?? 0, lastMonthValue: Math.round(rows.reduce((t, r) => t + r.refValue, 0)) };
  }).filter((l, i, all) => all.findIndex((x) => norm(x.platform) === norm(l.platform)) === i);
  const lastMonthValue = Math.round((sheet?.rows ?? []).reduce((t, r) => t + r.refValue, 0));
  const planValue = sumOrNull((sheet?.rows ?? []).map((r) => r.value)), planQty = sumOrNull((sheet?.rows ?? []).map((r) => r.qty)), planAdSpend = sumOrNull((sheet?.rows ?? []).map((r) => r.adSpend));
  const by = planValue ? 'value' as const : planQty ? 'qty' as const : null;
  if (!sheet || !by) return { ...base, status: sheet ? 'not_entered' : 'no_sheet', by: null, plan: null, achieved: achievedValue, share: null, projected: pace > 0 ? Math.round(achievedValue / pace) : null, neededPerDay: null, planAdSpend, lastMonthValue, lines };
  const plan = by === 'value' ? planValue! : planQty!, achieved = by === 'value' ? achievedValue : achievedQty, share = achieved / plan;
  const against = pace > 0 ? share / pace : null;   // 1 = exactly on pace
  const status: PlanStatus = against == null ? 'on_track' : against >= 1.05 ? 'ahead' : against >= 0.9 ? 'on_track' : against >= 0.7 ? 'behind' : 'far_behind';
  return { ...base, status, by, plan, achieved, share, projected: pace > 0 ? Math.round(achieved / pace) : null, neededPerDay: daysLeft > 0 ? Math.max(0, (plan - achieved) / daysLeft) : null, planAdSpend, lastMonthValue, lines };
}

// ── signals: one list for "what is going wrong", "highlights" and "action items" ─────────────────────────────────────

export interface Signal {
  tone: 'bad' | 'warn' | 'good'; area: 'sales' | 'ads' | 'plan' | 'stock' | 'wallet' | 'data';
  brand: string; brandName: string; platform: string; title: string; detail: string; action?: string;
}

const ACTION: Record<Alert['kind'], string> = {
  sales: 'Check stock, buy box, listing status and whether the ads are running on this platform.',
  acos: 'Go through search terms and bids, and pause the spend that is not selling.',
  stale: 'Upload the latest portal report, or check that the morning run reached this brand.',
  wallet: 'Ask the brand to top up the ads balance on this platform before the ads stop.',
};

/** The Command Centre alerts (last 7 days against the 7 before), as signals. */
export const alertSignals = (alerts: Alert[]): Signal[] => alerts.map((a) => ({
  tone: a.level === 'critical' ? 'bad' : 'warn', area: a.kind === 'acos' ? 'ads' : a.kind === 'stale' ? 'data' : a.kind, brand: a.brand, brandName: a.brandName, platform: a.platform, title: a.title, detail: a.detail, action: ACTION[a.kind],
}));

const weekBefore = (days: DayLine[], last: string) => { const from = shiftDay(last, -7); return days.filter((d) => d.date >= from && d.date < last); };

/** Anything unusual on the latest day of each platform, and the good and bad moves of the month so far. */
export function anomaliesOf(b: BrandView): Signal[] {
  const out: Signal[] = [], add = (platform: string, s: Omit<Signal, 'brand' | 'brandName' | 'platform'>) => out.push({ brand: b.slug, brandName: b.name, platform, ...s });
  const cur = b.currency, flagged = new Set(b.alerts.map((a) => `${a.platform}|${a.kind}`));
  for (const p of b.platforms) {
    const last = p.days[p.days.length - 1], behindDays = daysBetween(p.lastDate, b.lastDate);
    if (behindDays > 3) add(p.platform, { tone: 'warn', area: 'data', title: `No figures since ${nice(p.lastDate)}`, detail: `The other platforms of this brand have figures up to ${nice(b.lastDate)}.`, action: 'Upload the latest report for this platform.' });
    else if (last && last.date === p.lastDate) {
      const week = weekBefore(p.days, last.date), avg = (f: (d: DayLine) => number) => week.reduce((t, d) => t + f(d), 0) / 7;
      const rev = avg((d) => d.revenue), spend = avg((d) => d.adSpend);
      // a day with no sales at all is left to the 7-day run rate: portals often report the latest day late
      if (rev > 0 && last.units > 0 && last.revenue <= rev * 0.4) add(p.platform, { tone: 'warn', area: 'sales', title: `Sales on ${nice(last.date)} were ${pc(1 - last.revenue / rev)} below the daily average`, detail: `${cur} ${whole(last.revenue)} on ${nice(last.date)} against ${cur} ${whole(rev)} a day in the week before. The latest day can still fill in if the portal reports late.`, action: 'Open the portal and check that the listings are live, in stock and winning the buy box.' });
      else if (rev > 0 && last.units >= 5 && last.revenue >= rev * 2.5) add(p.platform, { tone: 'good', area: 'sales', title: `Sales jumped on ${nice(last.date)}`, detail: `${cur} ${whole(last.revenue)} on ${nice(last.date)} against ${cur} ${whole(rev)} a day in the week before.` });
      // ads stopped: nothing spent on the last two days, after spending on most days of the week before those
      const dayBefore = shiftDay(last.date, -1), spentOn = (date: string) => p.days.find((d) => d.date === date)?.adSpend ?? 0, earlier = weekBefore(p.days, dayBefore);
      if (last.adSpend === 0 && spentOn(dayBefore) === 0 && earlier.filter((d) => d.adSpend > 0).length >= 4) add(p.platform, { tone: 'bad', area: 'ads', title: `No ad spend for two days (${nice(dayBefore)} and ${nice(last.date)})`, detail: `Ads spent about ${cur} ${whole(earlier.reduce((t, d) => t + d.adSpend, 0) / 7)} a day in the week before. The budget, the ads balance or a paused campaign could be the reason.`, action: 'Check the ads balance and the campaign status on this platform today.' });
      else if (spend > 0 && last.adSpend >= spend * 2 && last.adSales < last.adSpend / TARGET_ACOS) add(p.platform, { tone: 'warn', area: 'ads', title: `Ad spend doubled on ${nice(last.date)} without the sales to match`, detail: `${cur} ${whole(last.adSpend)} on ${nice(last.date)} against ${cur} ${whole(spend)} a day in the week before. Sales from ads that day: ${cur} ${whole(last.adSales)}.`, action: 'Check for a bid or budget change, and that the extra spend is bringing sales.' });
      const three = p.days.slice(-3);
      if (!flagged.has(`${p.platform}|acos`) && three.length === 3 && three.every((d) => d.adSpend > 0 && d.adSales === 0)) add(p.platform, { tone: 'warn', area: 'ads', title: 'Three days of ad spend with no sales from ads', detail: `${cur} ${whole(three.reduce((t, d) => t + d.adSpend, 0))} spent from ${nice(three[0].date)} to ${nice(three[2].date)} with no ad sales.`, action: 'Review the campaigns and search terms that are spending without selling.' });
    }
    // the month so far against the same days last month
    if (p.revenueChange != null && p.prev.revenue > 0) {
      if (p.revenueChange >= 0.2 && p.cur.revenue > 0) add(p.platform, { tone: 'good', area: 'sales', title: `Sales up ${pc(p.revenueChange)} this month`, detail: `${cur} ${whole(p.cur.revenue)} so far against ${cur} ${whole(p.prev.revenue)} in the same days last month.` });
      else if (p.revenueChange <= -0.2 && !flagged.has(`${p.platform}|sales`)) add(p.platform, { tone: p.revenueChange <= -0.4 ? 'bad' : 'warn', area: 'sales', title: `Sales down ${pc(-p.revenueChange)} this month`, detail: `${cur} ${whole(p.cur.revenue)} so far against ${cur} ${whole(p.prev.revenue)} in the same days last month.`, action: 'Find the products behind the fall and what changed on them: stock, price, ads or listing.' });
    }
    if (p.acos != null && p.prevAcos != null && p.prevAcos < 9.99 && p.acos <= TARGET_ACOS && p.acos <= p.prevAcos * 0.8) add(p.platform, { tone: 'good', area: 'ads', title: `ACoS improved to ${pc(p.acos)}`, detail: `It was ${pc(p.prevAcos)} in the same days last month.` });
  }
  return out;
}

export function planSignals(b: BrandView, plan: PlanView): Signal[] {
  const base = { area: 'plan' as const, brand: b.slug, brandName: b.name, platform: '' }, cur = b.currency, unit = plan.by === 'qty' ? 'units' : cur;
  if (plan.status === 'not_entered') return [{ ...base, tone: 'warn', title: 'This month’s plan is not entered', detail: `The plan sheet is there, with last month’s figures for reference${plan.lastMonthValue ? ` (${cur} ${whole(plan.lastMonthValue)})` : ''}, but Plan Qty and Plan Value are empty.`, action: 'Fill Plan Qty, Plan Value and Plan Ad Spend in the plan sheet.' }];
  if (plan.plan == null || plan.share == null) return [];
  const line = `${unit} ${whole(plan.achieved)} of ${whole(plan.plan)} (${pc(plan.share)}) with ${pc(plan.pace)} of the month gone.`;
  if (plan.status === 'behind' || plan.status === 'far_behind') return [{ ...base, tone: plan.status === 'far_behind' ? 'bad' : 'warn', title: `Behind plan: ${pc(plan.share)} achieved, ${pc(plan.pace)} of the month gone`, detail: `${line}${plan.projected != null ? ` At this rate the month ends near ${unit} ${whole(plan.projected)}.` : ''}`, action: plan.neededPerDay != null ? `Needs about ${unit} ${whole(plan.neededPerDay)} a day for the ${plan.daysLeft} days left. Decide what will close the gap: offers, ads, stock or new listings.` : undefined }];
  if (plan.status === 'ahead') return [{ ...base, tone: 'good', title: `Ahead of plan: ${pc(plan.share)} achieved`, detail: line }];
  return [];
}

// ── stock health ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Inventory health (Vineeth, 10 Dec 2026): 20 days of cover is healthy. Cover counts the stock in hand plus what is on
 * the way: stock in transit, a booked appointment and open purchase orders.
 */
export interface StockLine {
  platform: string; sku: string; product: string; stock: number; inbound: number; perDay: number;
  cover: number | null; coverAll: number | null; reorder: number; state: 'out' | 'low' | 'ok' | 'slow';
}
export interface StockView { tracked: number; out: number; low: number; slow: number; healthy: number; lines: StockLine[] }
export const LOW_COVER_DAYS = 20, SLOW_COVER_DAYS = 120;
/** Units on the way for one product on one platform. Key: `${platform}|${sku}`, both lower case. */
export type InboundMap = Map<string, number>;
export const inboundKey = (platform: string, sku: string) => `${platform.trim().toLowerCase()}|${sku.trim().toLowerCase()}`;

/** Days of stock left for each product with a stock figure, from what sold a day over the period shown. */
export function stockOf(b: BrandView, inbound: InboundMap = new Map()): StockView {
  const span = new Map(b.platforms.map((p) => [p.platform, Math.max(1, daysBetween(p.from, p.to) + 1)]));
  const lines: StockLine[] = b.skus.filter((s) => s.stock != null).map((s) => {
    const perDay = s.units / (span.get(s.platform) ?? 7), stock = s.stock as number, inb = inbound.get(inboundKey(s.platform, s.sku)) ?? 0;
    const cover = perDay > 0 ? Math.max(0, stock) / perDay : null, coverAll = perDay > 0 ? (Math.max(0, stock) + inb) / perDay : null;
    const reorder = perDay > 0 ? Math.max(0, Math.ceil(LOW_COVER_DAYS * perDay - Math.max(0, stock) - inb)) : 0;
    const state: StockLine['state'] = stock <= 0 && inb <= 0 ? 'out' : coverAll != null && coverAll < LOW_COVER_DAYS ? 'low' : coverAll == null || coverAll > SLOW_COVER_DAYS ? 'slow' : 'ok';
    return { platform: s.platform, sku: s.sku, product: s.product, stock, inbound: inb, perDay, cover, coverAll, reorder, state };
  });
  const rank = { out: 0, low: 1, slow: 2, ok: 3 };
  lines.sort((a, c) => rank[a.state] - rank[c.state] || c.perDay - a.perDay);
  const count = (st: StockLine['state']) => lines.filter((l) => l.state === st).length;
  return { tracked: lines.length, out: count('out'), low: count('low'), slow: count('slow'), healthy: count('ok'), lines };
}

export function stockSignals(b: BrandView, st: StockView): Signal[] {
  const out: Signal[] = [], names = (state: StockLine['state']) => st.lines.filter((l) => l.state === state && l.perDay > 0).slice(0, 3).map((l) => l.product.slice(0, 40)).join('; ');
  const selling = st.lines.filter((l) => l.state === 'out' && l.perDay > 0).length;
  if (selling) out.push({ tone: 'bad', area: 'stock', brand: b.slug, brandName: b.name, platform: '', title: `${selling} selling product${selling === 1 ? ' is' : 's are'} out of stock`, detail: names('out'), action: 'Send stock or raise the purchase order for these products now.' });
  if (st.low) out.push({ tone: 'warn', area: 'stock', brand: b.slug, brandName: b.name, platform: '', title: `${st.low} product${st.low === 1 ? ' has' : 's have'} under ${LOW_COVER_DAYS} days of stock`, detail: names('low'), action: 'Plan the next replenishment for these products this week.' });
  return out;
}

// ── ads balance ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface WalletRow { brand: string; platform: string; balance: number | null; lowAt: number | null; noWallet: boolean; updatedDay: string; updatedByName: string }
/** One line of a brand's "Ads Wallet Balance" sheet: Date (IST), Time, Platform, Account/Market, Wallet balance, Currency, Notes. */
export interface WalletSheetRow { day: string; time: string; platform: string; market: string; balance: number; currency: string }
export interface WalletSheet { brand: string; rows: WalletSheetRow[] }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** A day as typed in a sheet: 2026-12-08, 08/12/2026, 08-12-2026 or 08-Dec-2026 (day first, as in India). */
export function sheetDay(v: string): string | null {
  const t = v.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[\/.\- ]([A-Za-z]{3,9}|\d{1,2})[\/.\- ](\d{4})/.exec(t);
  if (!m) return null;
  const mon = /^\d+$/.test(m[2]) ? Number(m[2]) : MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
  return mon >= 1 && mon <= 12 && Number(m[1]) >= 1 && Number(m[1]) <= 31 ? `${m[3]}-${String(mon).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

export function walletSheetRows(csv: string): WalletSheetRow[] {
  const [head, ...body] = parseCsv(csv);
  if (!head) return [];
  const col = (re: RegExp) => head.findIndex((h) => re.test(h.trim()));
  const iDay = col(/^date/i), iTime = col(/^time/i), iPlat = col(/^platform/i), iMkt = col(/account|market/i), iBal = col(/balance/i), iCur = col(/^currency/i);
  if (iDay < 0 || iPlat < 0 || iBal < 0) return [];
  const out: WalletSheetRow[] = [];
  for (const r of body) {
    const day = sheetDay(r[iDay] ?? ''), platform = (r[iPlat] ?? '').trim(), raw = (r[iBal] ?? '').replace(/[^0-9.\-]/g, ''), balance = Number(raw);
    if (!day || !platform || raw === '' || !Number.isFinite(balance)) continue;
    out.push({ day, time: iTime >= 0 ? (r[iTime] ?? '').trim() : '', platform, market: iMkt >= 0 ? (r[iMkt] ?? '').trim() : '', balance, currency: iCur >= 0 ? (r[iCur] ?? '').trim().toUpperCase() : '' });
  }
  return out;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const MARKET_OF: Record<string, string> = { AED: 'uae', SAR: 'ksa' };

/**
 * The newest balance per brand and platform from the wallet sheets, matched to the brand files. A sheet named for a
 * company with several brand files ("boAt") is split by its Account/Market column or currency. A platform is matched
 * to the name used in the sales files where one fits; otherwise the sheet's own name is kept.
 */
export function sheetWallets(sheets: WalletSheet[], brands: { slug: string; platforms: string[] }[], matches: (slug: string, name: string) => boolean): WalletRow[] {
  const best = new Map<string, { row: WalletRow; at: string }>();
  for (const sh of sheets) {
    const name = squash(sh.brand), cands = brands.filter((b) => matches(b.slug, name));
    for (const r of sh.rows) {
      const hint = squash(r.market), cur = MARKET_OF[r.currency];
      const b = cands.length <= 1 ? cands[0] : cands.find((c) => (hint && c.slug.split('-').some((w) => hint.includes(w) && w !== name)) || (cur && c.slug.includes(cur)));
      if (!b) continue;
      const want = squash(r.platform), full = squash(`${r.platform}${r.market}`);
      const fits = b.platforms.filter((p) => { const n = squash(p); return n === want || n === full || n.includes(want) || want.includes(n); });
      const platform = (fits.find((p) => squash(p) === want || squash(p) === full) ?? fits.find((p) => hint && squash(p).includes(hint)) ?? fits.find((p) => !/vendor/i.test(p)) ?? fits[0]) ?? (r.market ? `${r.platform} ${r.market}` : r.platform);
      const key = `${b.slug}|${platform}`, at = `${r.day} ${r.time}`, had = best.get(key);
      if (!had || at >= had.at) best.set(key, { at, row: { brand: b.slug, platform, balance: r.balance, lowAt: null, noWallet: false, updatedDay: r.day, updatedByName: 'Ads wallet sheet' } });
    }
  }
  return [...best.values()].map((v) => v.row);
}

/** Typed balances and sheet balances together: the newer one wins (the sheet on the same day), and the typed minimum is kept. */
export function mergeWallets(typed: WalletRow[], sheet: WalletRow[]): WalletRow[] {
  const out = new Map(typed.map((r) => [`${r.brand}|${r.platform}`, r]));
  for (const s of sheet) {
    const k = `${s.brand}|${s.platform}`, t = out.get(k);
    if (!t || t.balance == null || s.updatedDay >= t.updatedDay) out.set(k, { ...s, lowAt: t?.lowAt ?? null });
  }
  return [...out.values()];
}

export type WalletState = 'not_entered' | 'no_wallet' | 'ok' | 'low' | 'critical';
export interface WalletView {
  brand: string; brandName: string; platform: string; currency: string; avgDaily: number;
  balance: number | null; estimated: number | null; cover: number | null; lowAt: number | null;
  state: WalletState; updatedDay: string | null; updatedByName: string | null; old: boolean;   // old = typed in more than 7 days ago
}
export const WALLET_LOW_DAYS = 7, WALLET_CRITICAL_DAYS = 3;

const avgAdSpend = (p: PlatformView) => p.days.filter((d) => d.date > shiftDay(p.lastDate, -7) && d.date <= p.lastDate).reduce((t, d) => t + d.adSpend, 0) / 7;

/**
 * One line per platform that runs ads (or has a balance on record). The balance on record is brought forward by taking
 * off the ad spend of every day after the day it was typed in, then set against the daily ad spend of the last 7 days.
 */
export function walletsOf(b: BrandView, rows: WalletRow[], today: string): WalletView[] {
  const mine = rows.filter((r) => r.brand === b.slug);
  const names = [...new Set([...b.platforms.filter((p) => avgAdSpend(p) > 0).map((p) => p.platform), ...mine.map((r) => r.platform)])];
  return names.map((platform): WalletView => {
    const p = b.platforms.find((x) => x.platform === platform), r = mine.find((x) => x.platform === platform), avgDaily = p ? avgAdSpend(p) : 0;
    const base = { brand: b.slug, brandName: b.name, platform, currency: b.currency, avgDaily, lowAt: r?.lowAt ?? null, updatedDay: r?.updatedDay ?? null, updatedByName: r?.updatedByName ?? null, old: !!r && daysBetween(r.updatedDay, today) > 7 };
    if (r?.noWallet) return { ...base, balance: null, estimated: null, cover: null, state: 'no_wallet' };
    if (!r || r.balance == null) return { ...base, balance: null, estimated: null, cover: null, state: 'not_entered' };
    const spentSince = (p?.days ?? []).filter((d) => d.date > r.updatedDay).reduce((t, d) => t + d.adSpend, 0);
    const estimated = Math.max(0, r.balance - spentSince), cover = avgDaily > 0 ? estimated / avgDaily : null;
    const state: WalletState = (cover != null && cover < WALLET_CRITICAL_DAYS) || (avgDaily > 0 && estimated <= 0) ? 'critical'
      : (cover != null && cover < WALLET_LOW_DAYS) || (r.lowAt != null && estimated <= r.lowAt) ? 'low' : 'ok';
    return { ...base, balance: r.balance, estimated, cover, state };
  });
}

/** A low balance as a Command Centre alert, so the daily run turns it into a task for the KAM. */
export const walletAlerts = (wallets: WalletView[]): Alert[] => wallets.filter((w) => w.state === 'low' || w.state === 'critical').map((w) => ({
  level: w.state === 'critical' ? 'critical' : 'watch', kind: 'wallet', brand: w.brand, brandName: w.brandName, platform: w.platform,
  title: w.cover != null ? `Ads balance low: about ${Math.max(0, Math.floor(w.cover))} day${Math.floor(w.cover) === 1 ? '' : 's'} left` : 'Ads balance is under the minimum set',
  detail: `About ${w.currency} ${whole(w.estimated ?? 0)} left (${w.currency} ${whole(w.balance ?? 0)} entered on ${w.updatedDay ? nice(w.updatedDay) : 'an earlier day'}, less the ad spend since). Ads are spending ${w.currency} ${whole(w.avgDaily)} a day.${w.lowAt != null ? ` Minimum set: ${w.currency} ${whole(w.lowAt)}.` : ''}`,
}));

export const walletSignals = (wallets: WalletView[]): Signal[] => [
  ...alertSignals(walletAlerts(wallets)),
  ...wallets.filter((w) => w.state === 'not_entered').map((w): Signal => ({ tone: 'warn', area: 'wallet', brand: w.brand, brandName: w.brandName, platform: w.platform, title: 'Ads balance not entered', detail: `Ads are spending about ${w.currency} ${whole(w.avgDaily)} a day here and no balance is on record.`, action: 'Type today’s ads balance in the Ads balance table below (or mark it as billed to a card).' })),
];

const ORDER = { bad: 0, warn: 1, good: 2 };
export const sortSignals = (s: Signal[]) => [...s].sort((a, c) => ORDER[a.tone] - ORDER[c.tone] || a.brandName.localeCompare(c.brandName));
