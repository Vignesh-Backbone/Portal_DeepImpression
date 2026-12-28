/**
 * Marketplace PO tracker: the rules (Vineeth, 22 Dec 2026; Blinkit added 23 Dec 2026). No database, no network; used
 * by the page and the server.
 *
 *   PO (from a mail to info@, or typed by Waseem's team) -> delivery date -> invoice against the PO -> GRN date and
 *   slip against the invoice -> payment due 30 days after the GRN -> Afaq is reminded on the due date and the day
 *   after -> still unpaid: escalated. Flipkart Minutes is escalated by mail; Blinkit takes payment queries only on its
 *   Partners Biz portal, so a person raises it there.
 *
 * The marketplace pays the brand, not Backbone, so nothing here is posted to Finance.
 */
import { addDays, r2 } from '@/lib/retail/math';

export const PAYMENT_DAYS = 30;
export type Platform = 'BLINKIT' | 'FLIPKART' | 'FIRSTCLUB';
/**
 * days: the payment terms when the PO does not state them. Blinkit's PO states "Payment Terms: 30 Days"; First Club's
 * are taken as 30 until a PO says otherwise (First Club added on Vineeth's word, 28 Dec 2026).
 * escalation: MAIL = Desk mails the marketplace. PORTAL = a person raises the overdue payment themselves, at `raise`,
 * and marks it here; Desk sends nothing.
 */
export const PLATFORMS: Record<Platform, { name: string; short: string; days: number; escalation: 'MAIL' | 'PORTAL'; raise: string }> = {
  BLINKIT: { name: 'Blinkit', short: 'Blinkit', days: 30, escalation: 'PORTAL', raise: 'Blinkit Partners Biz portal' },
  FLIPKART: { name: 'Flipkart Minutes', short: 'Flipkart', days: PAYMENT_DAYS, escalation: 'MAIL', raise: 'Flipkart Minutes team' },
  FIRSTCLUB: { name: 'First Club', short: 'First Club', days: 30, escalation: 'PORTAL', raise: 'First Club team' },
};
export const PLATFORM_KEYS = Object.keys(PLATFORMS) as Platform[];
/** A PO saved before Blinkit was added has no platform: it is Flipkart's. */
export const platformOf = (v: string | null | undefined): Platform => ((PLATFORM_KEYS as string[]).includes(v ?? '') ? (v as Platform) : 'FLIPKART');
/** 'on the Blinkit Partners Biz portal', 'with the First Club team': where a person raises an overdue payment. */
export const raisedAt = (to: string) => `${/portal/i.test(to) ? 'on' : 'with'} the ${to}`;
export const AFAQ = 'cfx5bv0klin2qf0ug50rfbcj6', WASEEM = 'ctyoulvxxqoct8mrrpau0zcu8';
/** Who opens the tracker by name, besides admins and the Operations team: Afaq and Waseem run it; Arun Das leads Shrikrishna Sweets (Vineeth, 24 Dec 2026). Reminders still go only to Afaq and Waseem. */
export const PO_PEOPLE: readonly string[] = [AFAQ, WASEEM, 'cbsdang7pee2e9bgyb6iohs97'];

/** The clients whose page carries the tracker, as their "Marketplace POs" tab. Vineeth, 23 Dec 2026: "the marketplace PO
 *  session is required only for Srikrishna sweets now, so can we build it under srikrishna sweets instead of a separate Tab".
 *  Another client that starts taking marketplace POs is one more id here. */
export const PO_CLIENT_IDS: readonly string[] = ['c1bv0fxbb6shr72k1urzgchw9']; // Shrikrishna Sweets

/** The WhatsApp groups whose files (invoices, GRNs, delivery proofs) Desk takes in, and the client each belongs to
 *  (Vineeth, 27 Dec 2026). Files from any other group are not taken. */
const SKS = 'c1bv0fxbb6shr72k1urzgchw9';
export const WA_PO_GROUPS: Readonly<Record<string, string>> = {
  '120363431647670345@g.us': SKS, // Sri Krishna Sweets operations group
  '120363433925245263@g.us': SKS, // the older Sri Krishna Sweets group (Vk SKS)
  '120363433028537858@g.us': SKS, // the group where Vineeth asked for the Flipkart POs, invoices and GRNs (24 Dec 2026)
};
export type WaKind = 'INVOICE' | 'GRN' | 'POD' | 'PO' | 'OTHER' | 'UNREAD' | 'NO_FILE';
export const WA_KIND_LABEL: Record<WaKind, string> = { INVOICE: 'Invoice', GRN: 'GRN', POD: 'Delivery proof', PO: 'Purchase order', OTHER: 'Other document', UNREAD: 'Could not be read', NO_FILE: 'No file received' };
/** What Desk read from a WhatsApp file. Nothing here is saved on a PO until a person confirms it. */
export interface WaRead { poNo: string | null; invoiceNo: string | null; invoiceDate: string | null; invoiceValue: number | null; units: number | null; grnNo: string | null; grnDate: string | null; grnValue: number | null }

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

export type Stage = 'CHECK' | 'DELIVERY' | 'INVOICE' | 'GRN' | 'PAYMENT' | 'DUE' | 'ESCALATE' | 'ESCALATED' | 'PAID' | 'CANCELLED';
export const STAGES: Stage[] = ['CHECK', 'DELIVERY', 'INVOICE', 'GRN', 'PAYMENT', 'DUE', 'ESCALATE', 'ESCALATED', 'PAID', 'CANCELLED'];
export const STAGE_LABEL: Record<Stage, string> = {
  CHECK: 'Check the PO', DELIVERY: 'Delivery date needed', INVOICE: 'Invoice needed', GRN: 'Waiting for GRN', PAYMENT: 'Payment not due yet', DUE: 'Payment due',
  ESCALATE: 'Overdue: escalate', ESCALATED: 'Escalated', PAID: 'Paid', CANCELLED: 'Cancelled',
};

export interface PoLine { sku: string; name: string; qty: number; price: number | null }
export interface Grn { date: string; no: string | null; value: number; units: number | null; by: string; at: string }
export interface Receipt { id: string; date: string; amount: number; utr: string | null; note: string | null; /** closes the invoice even when less came in (deductions) */ settles: boolean; by: string; at: string }
/**
 * An invoice raised against the PO (24 Dec 2026). A PO can have several, one per supply. The GRN is against the
 * invoice, so the due date, the payments and the escalation are the invoice's too.
 */
export interface Invoice {
  id: string; no: string; date: string; value: number; units: number | null; grn: Grn | null; dueOn: string | null; receipts: Receipt[];
  escalatedAt: string | null; escalation: { at: string; by: string; to: string[]; count: number } | null; by: string; at: string;
}
export interface PoFacts {
  needsCheck: boolean; deliveryDate: string | null; value: number | null; invoices: Invoice[]; cancelledAt: string | Date | null; platform?: string | null;
}

export const cleanPoNo = (v: string) => v.toUpperCase().replace(/\s+/g, '');
export const dueDate = (grnDate: string, days = PAYMENT_DAYS) => addDays(grnDate, days);

/** What the marketplace owes on an invoice: the value it received (GRN), less what it has paid. */
export function moneyOf(i: Pick<Invoice, 'grn' | 'receipts'>): { payable: number; paid: number; outstanding: number; deducted: number } {
  const payable = i.grn?.value ?? 0, paid = r2(i.receipts.reduce((s, r) => s + r.amount, 0)), left = r2(Math.max(0, payable - paid));
  const settled = i.receipts.some((r) => r.settles) || left <= 1;
  return { payable, paid, outstanding: settled ? 0 : left, deducted: settled ? left : 0 };
}
/** The PO's money: all its invoices together. */
export function poMoney(p: Pick<PoFacts, 'invoices'>) {
  const t = { invoiced: 0, payable: 0, paid: 0, outstanding: 0, deducted: 0 };
  for (const i of p.invoices) { const m = moneyOf(i); t.invoiced = r2(t.invoiced + i.value); for (const k of ['payable', 'paid', 'outstanding', 'deducted'] as const) t[k] = r2(t[k] + m[k]); }
  return t;
}

export type InvStage = 'GRN' | 'PAYMENT' | 'DUE' | 'ESCALATE' | 'ESCALATED' | 'PAID';
export function invStage(i: Invoice, today: string): InvStage {
  if (!i.grn || !i.dueOn) return 'GRN';
  if (moneyOf(i).outstanding <= 0) return 'PAID';
  if (today < i.dueOn) return 'PAYMENT';
  if (i.escalatedAt) return 'ESCALATED';
  return today <= addDays(i.dueOn, REMIND_DAYS) ? 'DUE' : 'ESCALATE';
}
/** A PO with several invoices shows the one that needs a person most; it is paid when every invoice is. */
const URGENT: InvStage[] = ['ESCALATE', 'DUE', 'ESCALATED', 'GRN', 'PAYMENT', 'PAID'];

export function stageOf(p: PoFacts, today: string): Stage {
  if (p.cancelledAt) return 'CANCELLED';
  if (p.needsCheck) return 'CHECK';
  if (!p.invoices.length) return p.deliveryDate ? 'INVOICE' : 'DELIVERY';
  const st = p.invoices.map((i) => invStage(i, today));
  return URGENT.find((u) => st.includes(u))!;
}

/** Days past the due date (0 when it is not late). */
export const daysLate = (dueOn: string | null, today: string) => (dueOn && today > dueOn ? Math.round((Date.parse(today) - Date.parse(dueOn)) / 864e5) : 0);

export interface Reminder { key: 'check' | 'delivery' | 'invoice' | 'grn' | 'due' | 'escalate' | 'chase'; line: string; id: string; /** the invoice it is about */ inv?: string }
type Named = PoFacts & { id: string; poNo: string; brandName: string };
const rs = (v: number) => `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** What has to be said about one PO today, one line per invoice that needs something. An escalated invoice is chased once a week. */
export function remindersFor(p: Named, today: string): Reminder[] {
  const who = `${PLATFORMS[platformOf(p.platform)].short}, ${p.brandName} ${p.poNo}`, id = p.id;
  switch (stageOf(p, today)) {
    case 'CANCELLED': return [];
    case 'CHECK': return [{ key: 'check', id, line: `${who}: read from a mail, check it` }];
    case 'DELIVERY': return [{ key: 'delivery', id, line: `${who}: fill in the delivery date` }];
    case 'INVOICE': return p.deliveryDate! < today ? [{ key: 'invoice', id, line: `${who}: delivery was ${p.deliveryDate}, add the invoice` }] : [];
  }
  return p.invoices.flatMap((i): Reminder[] => {
    const w = `${who}, invoice ${i.no}`, left = moneyOf(i).outstanding, late = daysLate(i.dueOn, today), inv = i.id;
    switch (invStage(i, today)) {
      case 'GRN': return (p.deliveryDate ?? i.date) < today ? [{ key: 'grn', id, inv, line: `${w}: ${p.deliveryDate ? `delivery was ${p.deliveryDate}, ` : ''}add the GRN date and slip` }] : [];
      case 'DUE': return [{ key: 'due', id, inv, line: `${w}: ${rs(left)} was due ${i.dueOn === today ? 'today' : 'yesterday'}. Update the payment received` }];
      case 'ESCALATE': return [{ key: 'escalate', id, inv, line: `${w}: ${rs(left)} is ${late} days late` }];
      case 'ESCALATED': return late % 7 === 0 ? [{ key: 'chase', id, inv, line: `${w}: ${rs(left)} still unpaid, ${late} days late, already escalated` }] : [];
      default: return [];
    }
  });
}

/** The dashboard's figures. Money pending and overdue is counted invoice by invoice. */
export function summary(list: PoFacts[], today: string) {
  const s = { open: 0, openValue: 0, delivery: 0, invoice: 0, grn: 0, outstanding: 0, dueSoon: 0, overdue: 0, overdueCount: 0, received: 0 };
  const week = addDays(today, 7), month = today.slice(0, 7);
  for (const p of list) {
    const st = stageOf(p, today);
    if (st === 'CANCELLED') continue;
    for (const i of p.invoices) for (const r of i.receipts) if (r.date.startsWith(month)) s.received = r2(s.received + r.amount);
    if (st === 'PAID') continue;
    s.open++; s.openValue = r2(s.openValue + (p.invoices.length ? p.invoices.reduce((t, i) => t + (i.grn?.value ?? i.value), 0) : p.value ?? 0));
    if (st === 'DELIVERY' || st === 'CHECK') s.delivery++;
    if (st === 'INVOICE') s.invoice++;
    if (st === 'GRN') s.grn++;
    for (const i of p.invoices) {
      const left = moneyOf(i).outstanding;
      if (left <= 0 || !i.dueOn) continue;
      s.outstanding = r2(s.outstanding + left);
      if (i.dueOn < today) { s.overdue = r2(s.overdue + left); s.overdueCount++; }
      else if (i.dueOn <= week) s.dueSoon = r2(s.dueSoon + left);
    }
  }
  return s;
}

/** Per month of the PO date, newest first: ordered, invoiced, received by the marketplace and paid. */
export function byMonth(list: (PoFacts & { poDate: string })[]) {
  const m = new Map<string, { month: string; pos: number; ordered: number; invoiced: number; grn: number; paid: number; outstanding: number }>();
  for (const p of list) {
    if (p.cancelledAt) continue;
    const k = p.poDate.slice(0, 7), r = m.get(k) ?? { month: k, pos: 0, ordered: 0, invoiced: 0, grn: 0, paid: 0, outstanding: 0 }, $ = poMoney(p);
    r.pos++; r.ordered = r2(r.ordered + (p.value ?? 0)); r.invoiced = r2(r.invoiced + $.invoiced); r.grn = r2(r.grn + $.payable); r.paid = r2(r.paid + $.paid); r.outstanding = r2(r.outstanding + $.outstanding);
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.month.localeCompare(a.month));
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const long = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The mail to Flipkart Minutes about one overdue invoice. */
export function escalationMail(p: Pick<Named, 'poNo' | 'brandName'> & { poDate: string; location: string | null; paymentDays: number }, i: Invoice, today: string): { subject: string; html: string } {
  const m = moneyOf(i), late = daysLate(i.dueOn, today);
  const rows: [string, string][] = [
    ['PO number', p.poNo], ['PO date', long(p.poDate)], ...(p.location ? [['Delivered to', p.location] as [string, string]] : []),
    ['Invoice', `${i.no}, ${long(i.date)}, ${rs(i.value)}`],
    ['GRN date', `${long(i.grn!.date)}${i.grn!.no ? ` (${i.grn!.no})` : ''}`], ['GRN value', rs(m.payable)], ...(m.paid ? [['Received so far', rs(m.paid)] as [string, string]] : []),
    ['Payment due', `${long(i.dueOn!)} (${p.paymentDays} days from GRN)`], ['Amount pending', rs(m.outstanding)],
  ];
  const html = `<div style="font:14px/1.5 Arial,sans-serif;color:#222"><p>Dear Flipkart Minutes team,</p><p>The payment for the ${esc(p.brandName)} invoice below was due on ${long(i.dueOn!)}${late ? ` and is now ${late} day${late === 1 ? '' : 's'} late` : ''}. Please release it, or tell us the expected payment date and the reason if any amount is on hold.</p><table style="border-collapse:collapse">${rows.map(([a, b]) => `<tr><td style="border:1px solid #ddd;padding:6px 10px;color:#666">${a}</td><td style="border:1px solid #ddd;padding:6px 10px"><b>${esc(b)}</b></td></tr>`).join('')}</table><p>The invoice and the GRN slip are available if you need a copy. Please share the UTR once it is paid.</p><p>Regards,<br>Backbone, on behalf of ${esc(p.brandName)}</p></div>`;
  return { subject: `Payment overdue: ${p.brandName} PO ${p.poNo}, invoice ${i.no}, ${rs(m.outstanding)}`, html };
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

type Tone = 'wait' | 'due' | 'late' | 'done' | 'off';
export interface ClientInvRow {
  no: string; date: string; value: number; grnDate: string | null; grnNo: string | null; grnValue: number | null; dueOn: string | null;
  payments: { date: string; amount: number; utr: string | null }[]; received: number; pending: number; deducted: number; late: number; status: string; tone: Tone;
}
export interface ClientPoRow {
  platform: Platform; poNo: string; poDate: string; poValue: number | null; deliveryDate: string | null; invoices: ClientInvRow[];
  invoiced: number; grnValue: number; received: number; pending: number; overdue: number; /** of the PO while it has no invoice */ status: string; tone: Tone;
}

/** One PO as its brand sees it: the dates and the money of each invoice, none of Backbone's notes. Null for a PO not checked yet. */
export function clientRow(p: PoFacts & { poNo: string; poDate: string }, today: string): ClientPoRow | null {
  const st = stageOf(p, today), platform = platformOf(p.platform), $ = poMoney(p);
  if (st === 'CHECK') return null;
  const invoices = p.invoices.map((i): ClientInvRow => {
    const m = moneyOf(i), s = invStage(i, today), late = m.outstanding > 0 ? daysLate(i.dueOn, today) : 0;
    const [status, tone]: [string, Tone] = st === 'CANCELLED' ? ['Cancelled', 'off'] : s === 'GRN' ? ['GRN awaited', 'wait'] : s === 'PAYMENT' ? ['Payment not due yet', 'wait']
      : s === 'PAID' ? [m.deducted > 1 ? 'Closed with a deduction' : 'Paid', 'done'] : late > 0 ? [i.escalatedAt ? `Overdue, escalated to ${PLATFORMS[platform].short}` : 'Payment overdue', 'late'] : ['Payment due today', 'due'];
    return { no: i.no, date: i.date, value: i.value, grnDate: i.grn?.date ?? null, grnNo: i.grn?.no ?? null, grnValue: i.grn?.value ?? null, dueOn: i.dueOn,
      payments: i.receipts.map((r) => ({ date: r.date, amount: r.amount, utr: r.utr })), received: m.paid, pending: m.outstanding, deducted: m.deducted, late, status, tone };
  });
  const [status, tone]: [string, Tone] = st === 'CANCELLED' ? ['Cancelled', 'off'] : st === 'DELIVERY' ? ['Delivery date awaited', 'wait'] : [p.deliveryDate && p.deliveryDate >= today ? 'Delivery scheduled' : 'Invoice awaited', 'wait'];
  return { platform, poNo: p.poNo, poDate: p.poDate, poValue: p.value, deliveryDate: p.deliveryDate, invoices, invoiced: $.invoiced, grnValue: $.payable, received: $.paid, pending: $.outstanding,
    overdue: r2(invoices.reduce((s, i) => s + (i.late > 0 ? i.pending : 0), 0)), status, tone };
}

/** A client's rows for the marketplace it chose; anything that is not a marketplace means all of them. */
export const onPlatform = (rows: ClientPoRow[], k: string | null | undefined): ClientPoRow[] => ((PLATFORM_KEYS as string[]).includes(k ?? '') ? rows.filter((r) => r.platform === k) : rows);

/** The totals above a client's list (cancelled POs left out). */
export function clientTotals(rows: ClientPoRow[]) {
  const live = rows.filter((r) => r.tone !== 'off'), sum = (f: (r: ClientPoRow) => number) => r2(live.reduce((s, r) => s + f(r), 0));
  return { pos: live.length, poValue: sum((r) => r.poValue ?? 0), invoiced: sum((r) => r.invoiced), grnValue: sum((r) => r.grnValue), received: sum((r) => r.received), pending: sum((r) => r.pending), overdue: sum((r) => r.overdue) };
}
