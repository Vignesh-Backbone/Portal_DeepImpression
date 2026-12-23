/**
 * Marketplace PO tracker: the rules (Vineeth, 22 Dec 2026; Blinkit added 23 Dec 2026). No database, no network; used
 * by the page and the server.
 *
 *   PO (from a mail to info@, or typed by Waseem's team) -> delivery date -> GRN date and slip -> payment due 30 days
 *   after the GRN -> Afaq is reminded on the due date and the day after -> still unpaid: escalated. Flipkart Minutes is
 *   escalated by mail; Blinkit takes payment queries only on its Partners Biz portal, so a person raises it there.
 *
 * The marketplace pays the brand, not Backbone, so nothing here is posted to Finance.
 */
import { addDays, r2 } from '@/lib/retail/math';

export const PAYMENT_DAYS = 30;
export type Platform = 'FLIPKART' | 'BLINKIT';
/** days: the payment terms when the PO does not state them. Blinkit's PO states "Payment Terms: 30 Days". */
export const PLATFORMS: Record<Platform, { name: string; short: string; days: number; escalation: 'MAIL' | 'PORTAL' }> = {
  FLIPKART: { name: 'Flipkart Minutes', short: 'Flipkart', days: PAYMENT_DAYS, escalation: 'MAIL' },
  BLINKIT: { name: 'Blinkit', short: 'Blinkit', days: 30, escalation: 'PORTAL' },
};
export const PLATFORM_KEYS = Object.keys(PLATFORMS) as Platform[];
/** A PO saved before Blinkit was added has no platform: it is Flipkart's. */
export const platformOf = (v: string | null | undefined): Platform => (v === 'BLINKIT' ? 'BLINKIT' : 'FLIPKART');
export const AFAQ = 'cfx5bv0klin2qf0ug50rfbcj6', WASEEM = 'ctyoulvxxqoct8mrrpau0zcu8';

/** The clients whose page carries the tracker, as their "Marketplace POs" tab. Vineeth, 23 Dec 2026: "the marketplace PO
 *  session is required only for Srikrishna sweets now, so can we build it under srikrishna sweets instead of a separate Tab".
 *  Another client that starts taking marketplace POs is one more id here. */
export const PO_CLIENT_IDS: readonly string[] = ['c1bv0fxbb6shr72k1urzgchw9']; // Shrikrishna Sweets

/** Where a PO opens: on its client's page when that page has the tab, else on the page of all POs. */
export const poLink = (p: { id: string; clientId?: string | null }) =>
  p.clientId && PO_CLIENT_IDS.includes(p.clientId) ? `/clients/${p.clientId}?tab=pos&po=${p.id}` : `/flipkart-pos?po=${p.id}`;
/** Where a list of POs opens: on the one client's page when they are all its own. */
export const posLink = (l: { id: string; clientId?: string | null }[]) => {
  if (l.length === 1) return poLink(l[0]);
  const c = l[0]?.clientId;
  return c && PO_CLIENT_IDS.includes(c) && l.every((p) => p.clientId === c) ? `/clients/${c}?tab=pos` : '/flipkart-pos';
};
/** Reminders go on the due date and this many days after it; the day after that it is escalated. */
export const REMIND_DAYS = 1;

export type Stage = 'CHECK' | 'DELIVERY' | 'GRN' | 'PAYMENT' | 'DUE' | 'ESCALATE' | 'ESCALATED' | 'PAID' | 'CANCELLED';
export const STAGES: Stage[] = ['CHECK', 'DELIVERY', 'GRN', 'PAYMENT', 'DUE', 'ESCALATE', 'ESCALATED', 'PAID', 'CANCELLED'];
export const STAGE_LABEL: Record<Stage, string> = {
  CHECK: 'Check the PO', DELIVERY: 'Delivery date needed', GRN: 'Waiting for GRN', PAYMENT: 'Payment not due yet', DUE: 'Payment due',
  ESCALATE: 'Overdue: escalate', ESCALATED: 'Escalated', PAID: 'Paid', CANCELLED: 'Cancelled',
};

export interface PoLine { sku: string; name: string; qty: number; price: number | null }
export interface Grn { date: string; no: string | null; value: number; units: number | null; by: string; at: string }
export interface Receipt { id: string; date: string; amount: number; utr: string | null; note: string | null; /** closes the PO even when less came in (deductions) */ settles: boolean; by: string; at: string }
export interface PoFacts {
  needsCheck: boolean; deliveryDate: string | null; grn: Grn | null; dueOn: string | null; value: number | null;
  receipts: Receipt[]; escalatedAt: string | Date | null; cancelledAt: string | Date | null; platform?: string | null;
}

export const cleanPoNo = (v: string) => v.toUpperCase().replace(/\s+/g, '');
export const dueDate = (grnDate: string, days = PAYMENT_DAYS) => addDays(grnDate, days);

/** What the marketplace owes on the PO: the value it received (GRN), less what it has paid. */
export function moneyOf(p: Pick<PoFacts, 'grn' | 'receipts'>): { payable: number; paid: number; outstanding: number; deducted: number } {
  const payable = p.grn?.value ?? 0, paid = r2(p.receipts.reduce((s, r) => s + r.amount, 0)), left = r2(Math.max(0, payable - paid));
  const settled = p.receipts.some((r) => r.settles) || left <= 1;
  return { payable, paid, outstanding: settled ? 0 : left, deducted: settled ? left : 0 };
}

export function stageOf(p: PoFacts, today: string): Stage {
  if (p.cancelledAt) return 'CANCELLED';
  if (p.needsCheck) return 'CHECK';
  if (p.grn && p.dueOn) {
    if (moneyOf(p).outstanding <= 0) return 'PAID';
    if (today < p.dueOn) return 'PAYMENT';
    if (p.escalatedAt) return 'ESCALATED';
    return today <= addDays(p.dueOn, REMIND_DAYS) ? 'DUE' : 'ESCALATE';
  }
  return p.deliveryDate ? 'GRN' : 'DELIVERY';
}

/** Days past the due date (0 when it is not late). */
export const daysLate = (dueOn: string | null, today: string) => (dueOn && today > dueOn ? Math.round((Date.parse(today) - Date.parse(dueOn)) / 864e5) : 0);

export interface Reminder { key: 'check' | 'delivery' | 'grn' | 'due' | 'escalate' | 'chase'; line: string; id: string }
type Named = PoFacts & { id: string; poNo: string; brandName: string };
const rs = (v: number) => `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** What has to be said about one PO today; null when nothing is asked of anyone. An escalated PO is chased once a week. */
export function reminderFor(p: Named, today: string): Reminder | null {
  const who = `${PLATFORMS[platformOf(p.platform)].short}, ${p.brandName} ${p.poNo}`, left = moneyOf(p).outstanding;
  switch (stageOf(p, today)) {
    case 'CHECK': return { key: 'check', id: p.id, line: `${who}: read from a mail, check it` };
    case 'DELIVERY': return { key: 'delivery', id: p.id, line: `${who}: fill in the delivery date` };
    case 'GRN': return p.deliveryDate! < today ? { key: 'grn', id: p.id, line: `${who}: delivery was ${p.deliveryDate}, add the GRN date and slip` } : null;
    case 'DUE': return { key: 'due', id: p.id, line: `${who}: ${rs(left)} was due ${p.dueOn === today ? 'today' : 'yesterday'}. Update the payment received` };
    case 'ESCALATE': return { key: 'escalate', id: p.id, line: `${who}: ${rs(left)} is ${daysLate(p.dueOn, today)} days late` };
    case 'ESCALATED': return daysLate(p.dueOn, today) % 7 === 0 ? { key: 'chase', id: p.id, line: `${who}: ${rs(left)} still unpaid, ${daysLate(p.dueOn, today)} days late, already escalated` } : null;
    default: return null;
  }
}

/** The dashboard's figures. */
export function summary(list: PoFacts[], today: string) {
  const s = { open: 0, openValue: 0, delivery: 0, grn: 0, outstanding: 0, dueSoon: 0, overdue: 0, overdueCount: 0, received: 0 };
  const week = addDays(today, 7), month = today.slice(0, 7);
  for (const p of list) {
    const st = stageOf(p, today), m = moneyOf(p);
    if (st === 'CANCELLED') continue;
    for (const r of p.receipts) if (r.date.startsWith(month)) s.received = r2(s.received + r.amount);
    if (st === 'PAID') continue;
    s.open++; s.openValue = r2(s.openValue + (p.grn?.value ?? p.value ?? 0)); s.outstanding = r2(s.outstanding + m.outstanding);
    if (st === 'DELIVERY' || st === 'CHECK') s.delivery++;
    if (st === 'GRN') s.grn++;
    if (m.outstanding > 0 && p.dueOn) {
      if (p.dueOn < today) { s.overdue = r2(s.overdue + m.outstanding); s.overdueCount++; }
      else if (p.dueOn <= week) s.dueSoon = r2(s.dueSoon + m.outstanding);
    }
  }
  return s;
}

/** Per month of the PO date, newest first: ordered, received by the marketplace and paid. */
export function byMonth(list: (PoFacts & { poDate: string })[]) {
  const m = new Map<string, { month: string; pos: number; ordered: number; grn: number; paid: number; outstanding: number }>();
  for (const p of list) {
    if (p.cancelledAt) continue;
    const k = p.poDate.slice(0, 7), r = m.get(k) ?? { month: k, pos: 0, ordered: 0, grn: 0, paid: 0, outstanding: 0 }, $ = moneyOf(p);
    r.pos++; r.ordered = r2(r.ordered + (p.value ?? 0)); r.grn = r2(r.grn + $.payable); r.paid = r2(r.paid + $.paid); r.outstanding = r2(r.outstanding + $.outstanding);
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.month.localeCompare(a.month));
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const long = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The mail to Flipkart Minutes about one overdue PO. */
export function escalationMail(p: Pick<Named, 'poNo' | 'brandName' | 'grn' | 'dueOn' | 'receipts'> & { poDate: string; location: string | null; paymentDays: number }, today: string): { subject: string; html: string } {
  const m = moneyOf(p), late = daysLate(p.dueOn, today);
  const rows: [string, string][] = [
    ['PO number', p.poNo], ['PO date', long(p.poDate)], ...(p.location ? [['Delivered to', p.location] as [string, string]] : []),
    ['GRN date', `${long(p.grn!.date)}${p.grn!.no ? ` (${p.grn!.no})` : ''}`], ['GRN value', rs(m.payable)], ...(m.paid ? [['Received so far', rs(m.paid)] as [string, string]] : []),
    ['Payment due', `${long(p.dueOn!)} (${p.paymentDays} days from GRN)`], ['Amount pending', rs(m.outstanding)],
  ];
  const html = `<div style="font:14px/1.5 Arial,sans-serif;color:#222"><p>Dear Flipkart Minutes team,</p><p>The payment for the ${esc(p.brandName)} purchase order below was due on ${long(p.dueOn!)}${late ? ` and is now ${late} day${late === 1 ? '' : 's'} late` : ''}. Please release it, or tell us the expected payment date and the reason if any amount is on hold.</p><table style="border-collapse:collapse">${rows.map(([a, b]) => `<tr><td style="border:1px solid #ddd;padding:6px 10px;color:#666">${a}</td><td style="border:1px solid #ddd;padding:6px 10px"><b>${esc(b)}</b></td></tr>`).join('')}</table><p>The GRN slip is available if you need a copy. Please share the UTR once it is paid.</p><p>Regards,<br>Backbone, on behalf of ${esc(p.brandName)}</p></div>`;
  return { subject: `Payment overdue: ${p.brandName} PO ${p.poNo}, ${rs(m.outstanding)}`, html };
}

// ── The client it belongs to, and what that client sees ─────────────────────

/** A name as it is compared: "Sri Krishna Sweets Pvt. Ltd." and "Shrikrishna Sweets" are the same brand. */
export const brandKey = (name: string) => name.toLowerCase().replace(/\b(private|pvt|limited|ltd|llp|india|foods?|products?|company|co)\b/g, '').replace(/[^a-z0-9]/g, '').replace(/sh/g, 's');

/** The one client a brand name on a PO means, or null when none or more than one could be meant. */
export function clientFor(brandName: string, clients: { id: string; name: string }[]): string | null {
  const k = brandKey(brandName);
  if (k.length < 3) return null;
  const hits = clients.filter((c) => { const n = brandKey(c.name); return n.length >= 3 && (n === k || k.startsWith(n) || n.startsWith(k)); });
  return hits.length === 1 ? hits[0].id : null;
}

export interface ClientPoRow {
  platform: Platform; poNo: string; poDate: string; poValue: number | null; deliveryDate: string | null; grnDate: string | null; grnNo: string | null; grnValue: number | null; dueOn: string | null;
  payments: { date: string; amount: number; utr: string | null }[]; received: number; pending: number; deducted: number; late: number; status: string; tone: 'wait' | 'due' | 'late' | 'done' | 'off';
}

/** One PO as its brand sees it: the dates and the money, none of Backbone's notes. Null for a PO not checked yet. */
export function clientRow(p: PoFacts & { poNo: string; poDate: string }, today: string): ClientPoRow | null {
  const st = stageOf(p, today), m = moneyOf(p), platform = platformOf(p.platform);
  if (st === 'CHECK') return null;
  const late = m.outstanding > 0 ? daysLate(p.dueOn, today) : 0;
  const [status, tone]: [string, ClientPoRow['tone']] =
    st === 'CANCELLED' ? ['Cancelled', 'off'] : st === 'DELIVERY' ? ['Delivery date awaited', 'wait'] : st === 'GRN' ? [p.deliveryDate! >= today ? 'Delivery scheduled' : 'Delivered, GRN awaited', 'wait']
    : st === 'PAYMENT' ? ['Payment not due yet', 'wait'] : st === 'PAID' ? [m.deducted > 1 ? 'Closed with a deduction' : 'Paid', 'done']
    : late > 0 ? [p.escalatedAt ? `Overdue, escalated to ${PLATFORMS[platform].short}` : 'Payment overdue', 'late'] : ['Payment due today', 'due'];
  return {
    platform, poNo: p.poNo, poDate: p.poDate, poValue: p.value, deliveryDate: p.deliveryDate, grnDate: p.grn?.date ?? null, grnNo: p.grn?.no ?? null, grnValue: p.grn?.value ?? null, dueOn: p.dueOn,
    payments: p.receipts.map((r) => ({ date: r.date, amount: r.amount, utr: r.utr })), received: m.paid, pending: m.outstanding, deducted: m.deducted, late, status, tone,
  };
}

/** The totals above a client's list (cancelled POs left out). */
export function clientTotals(rows: ClientPoRow[]) {
  const live = rows.filter((r) => r.tone !== 'off'), sum = (f: (r: ClientPoRow) => number) => r2(live.reduce((s, r) => s + f(r), 0));
  return { pos: live.length, poValue: sum((r) => r.poValue ?? 0), grnValue: sum((r) => r.grnValue ?? 0), received: sum((r) => r.received), pending: sum((r) => r.pending), overdue: sum((r) => (r.late > 0 ? r.pending : 0)) };
}
