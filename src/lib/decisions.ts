/**
 * "Needs your decision" on the Dashboard: the few things each person has to decide or act on now.
 * A KAM gets the calls on their own brands; who else gets what is in alertOwners.ts (Arun the brands, Anju the ads,
 * Waseem finance and operations, Vineeth the money to collect and pay and the proposals), and whoever brings a weekly
 * finance file gets that. Pure, so it can be tested.
 */
export interface Decision {
  tone: 'bad' | 'warn';
  label: string;          // the kind of call, e.g. "Ad wallet recharge"
  title: string;
  detail: string;
  action?: string;
  brand?: string;
  /** Where to act on it; empty when the person cannot open that page. */
  href: string;
  /** For a brand alert: the brand, so the Dashboard can make a task for it or open it on My Brands. */
  clientId?: string | null;
  slug?: string;
}

export interface SignalLike { tone: 'bad' | 'warn' | 'good'; area: string; brandName: string; platform: string; title: string; detail: string; action?: string; /** Someone marked it as handled on My Brands. */ handled?: boolean }

const AREA_LABEL: Record<string, string> = { wallet: 'Ad wallet recharge', stock: 'Stock / PO requirement', plan: 'Monthly plan', sales: 'Sales drop', ads: 'Ad spend' };
const AREA_ORDER = ['wallet', 'stock', 'plan', 'sales', 'ads'];

/**
 * Brand signals that need a call. `own` = these are the person's own brands (a KAM): amber ones count too.
 * For someone who sees every brand, only the red ones are shown, so the list stays short.
 */
export function brandDecisions(brands: { slug: string; name: string; clientId?: string | null; kam?: string | null; signals: SignalLike[] }[], own: boolean, areas?: readonly string[]): Decision[] {
  const out: Decision[] = [];
  for (const b of brands) for (const s of b.signals) {
    if (s.tone === 'good' || s.handled || !AREA_LABEL[s.area]) continue;
    if (areas && !areas.includes(s.area)) continue;
    if (!own && s.tone !== 'bad') continue;
    if (own && s.tone === 'warn' && (s.area === 'sales' || s.area === 'ads')) continue;
    out.push({
      tone: s.tone, label: AREA_LABEL[s.area], title: `${[s.brandName, s.platform].filter(Boolean).join(' · ')}: ${s.title}`, detail: s.detail, action: s.action,
      brand: !own && b.kam ? `${s.brandName} (${b.kam})` : s.brandName, href: `/my-brands?brand=${encodeURIComponent(b.slug)}`, clientId: b.clientId ?? null, slug: b.slug,
    });
  }
  const area = (d: Decision) => AREA_ORDER.findIndex((a) => AREA_LABEL[a] === d.label);
  return out.sort((a, c) => (a.tone === c.tone ? area(a) - area(c) : a.tone === 'bad' ? -1 : 1));
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const nice = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const addDays = (d: string, n: number) => new Date(new Date(`${d}T12:00:00Z`).getTime() + n * 86400e3).toISOString().slice(0, 10);

export interface CashInput {
  today: string;
  bankTotal: number | null;           // null = no bank statement uploaded
  bankAsOf: string | null;
  tallyThrough: string | null;
  receivables: { party: string; outstanding: number }[];
  dueSoon: { name: string; date: string; amount: number }[];   // regular payments falling due in the next 7 days
}

/** The money calls for an admin. */
export function cashDecisions(c: CashInput): Decision[] {
  const out: Decision[] = [];
  const due = c.dueSoon.reduce((n, r) => n + r.amount, 0);
  const first = [...c.dueSoon].sort((a, b) => a.date.localeCompare(b.date))[0];
  if (c.bankTotal == null && !c.tallyThrough) {
    out.push({ tone: 'warn', label: 'Cash flow', title: 'Cash position cannot be read yet', detail: 'No bank statement or Tally Day Book has been uploaded, so the Desk cannot show the balance, what is owed to us, or the month against plan.', action: 'Ask for the first uploads: Day Book from 1 April, and a statement for each account.', href: '/finance' });
  } else if (c.bankTotal != null && due > c.bankTotal) {
    out.push({ tone: 'bad', label: 'Cash flow', title: `Payments due this week are more than the bank balance`, detail: `${inr(due)} falls due in the next 7 days against ${inr(c.bankTotal)} in the bank${c.bankAsOf ? ` (as of ${nice(c.bankAsOf)})` : ''}.`, action: 'Decide what to pay, what to hold, and which receivable to chase first.', href: '/finance' });
  }
  const stale = c.bankAsOf && c.bankAsOf < addDays(c.today, -10);
  if (stale) out.push({ tone: 'warn', label: 'Cash flow', title: 'Bank balance is out of date', detail: `The last bank statement on the Desk ends ${nice(c.bankAsOf!)}.`, action: 'Ask for this week\'s statement.', href: '/finance' });
  if (due > 0 && !(c.bankTotal != null && due > c.bankTotal)) {
    out.push({ tone: 'warn', label: 'Payments due', title: `${inr(due)} of regular payments fall due in the next 7 days`, detail: `${c.dueSoon.length} payment${c.dueSoon.length === 1 ? '' : 's'}${first ? `, the first is ${first.name} on ${nice(first.date)}` : ''}.`, href: '/finance' });
  }
  const owed = c.receivables.filter((r) => r.outstanding > 0).sort((a, b) => b.outstanding - a.outstanding);
  if (owed.length) {
    const total = owed.reduce((n, r) => n + r.outstanding, 0);
    out.push({ tone: 'warn', label: 'Money to collect', title: `${inr(total)} is still to be received from ${owed.length} client${owed.length === 1 ? '' : 's'}`, detail: `Largest: ${owed.slice(0, 3).map((r) => `${r.party} ${inr(r.outstanding)}`).join(', ')}.`, action: 'Decide who to follow up with this week.', href: '/finance' });
  }
  return out;
}

export function approvalDecision(leaves: number, regularizations: number, other = 0): Decision[] {
  const n = leaves + regularizations + other;
  if (!n) return [];
  const parts = [leaves ? `${leaves} leave request${leaves === 1 ? '' : 's'}` : '', regularizations ? `${regularizations} attendance correction${regularizations === 1 ? '' : 's'}` : '', other ? `${other} work-from-home, leave change or joining date request${other === 1 ? '' : 's'}` : ''].filter(Boolean);
  return [{ tone: 'warn', label: 'Approvals', title: `${n} approval${n === 1 ? '' : 's'} waiting for you`, detail: `${parts.join(' and ')}.`, href: '/approvals' }];
}

const FOLLOW_UPLOADS = new Set(['Cash position cannot be read yet', 'Bank balance is out of date']);

/**
 * Vineeth's share of the money calls: what is owed to Backbone and what Backbone has to pay, not the file chasing.
 * Without a Tally Day Book nothing owed can be read, so that is said once: an empty list would look like "all paid".
 */
export function ownerMoney(c: CashInput): Decision[] {
  const items = cashDecisions(c).filter((d) => !FOLLOW_UPLOADS.has(d.title));
  if (!c.tallyThrough) items.push({ tone: 'warn', label: 'Money to collect', title: 'Pending client payments cannot be read yet', detail: 'No Tally Day Book is on the Desk, so it cannot tell who still owes Backbone.', action: 'Ask for the Day Book upload.', href: '/finance' });
  return items;
}

/**
 * The share of whoever runs finance and operations without the Finance section: payments falling due and files to
 * bring in. Never the bank balance or what clients owe, which stay with the admins.
 */
export function opsMoney(c: CashInput): Decision[] {
  const masked: CashInput = { ...c, bankTotal: null, tallyThrough: c.bankTotal != null ? c.tallyThrough ?? c.today : c.tallyThrough, receivables: [] };
  return cashDecisions(masked).map((d) => ({ ...d, href: '' }));
}

export interface LeadLine {
  id: string; name: string; company: string | null; stage: string; nextFollowUp: string | null;
  /** The brand's last mail that nobody has answered yet. */
  reply?: { at: string; text: string } | null;
  /** The last thing done on the lead (yyyy-MM-dd). */
  lastTouch: string;
  /** The meeting is over and no proposal has gone out: the day it has been waiting since (yyyy-MM-dd). */
  proposalDue?: string | null;
  /** The task Desk made for that proposal, e.g. "TASK-412". */
  proposalTask?: string | null;
}
export const QUIET_DAYS = 5;

/** The proposals waiting on Vineeth: a brand replied, a proposal is still to be sent, a follow-up is due, or a proposal has gone quiet. */
export function leadDecisions(leads: LeadLine[], today: string): Decision[] {
  const out: (Decision & { rank: number })[] = [];
  for (const l of leads) {
    if (l.stage === 'WON' || l.stage === 'LOST') continue;
    const who = l.company || l.name;
    if (l.reply) out.push({ rank: 0, tone: 'bad', label: 'Proposal reply', title: `${who} replied and is waiting for you`, detail: l.reply.text, action: 'Answer the mail.', href: '/sales' });
    else if (l.proposalDue) out.push({ rank: 1, tone: l.proposalDue <= addDays(today, -3) ? 'bad' : 'warn', label: 'Proposal to send', title: `Send the proposal to ${who}`, detail: `${l.proposalDue === today ? 'You met today' : `You met on ${nice(l.proposalDue)}`} and no proposal has gone out yet.${l.proposalTask ? ` It is on your task list as ${l.proposalTask}.` : ''}`, action: 'Send it with info@ in copy, or mark the deal Lost if it is off.', href: '/sales' });
    else if (l.nextFollowUp && l.nextFollowUp <= today) out.push({ rank: 2, tone: l.nextFollowUp < addDays(today, -2) ? 'bad' : 'warn', label: 'Follow-up due', title: `Follow up with ${who}`, detail: l.nextFollowUp === today ? 'The follow-up is due today.' : `The follow-up was due on ${nice(l.nextFollowUp)}.`, action: 'Call or write, then set the next follow-up date.', href: '/sales' });
    else if ((l.stage === 'PROPOSAL' || l.stage === 'NEGOTIATION') && !l.nextFollowUp && l.lastTouch <= addDays(today, -QUIET_DAYS)) out.push({ rank: 3, tone: 'warn', label: 'Proposal sent', title: `No answer yet from ${who}`, detail: `Nothing has happened since ${nice(l.lastTouch)}.`, action: 'Ask for their decision, or set a follow-up date.', href: '/sales' });
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...d }) => d);
}

/** A weekly finance file that has not reached last week yet. */
export function uploadDecisions(kinds: ('TALLY' | 'BANK')[], through: Partial<Record<'TALLY' | 'BANK', string | null>>, today: string): Decision[] {
  const cutoff = addDays(today, -8);
  return kinds.filter((k) => !through[k] || through[k]! < cutoff).map((k): Decision => ({
    tone: 'warn', label: 'Weekly upload', title: k === 'TALLY' ? 'Tally Day Book is due' : 'Bank statements are due',
    detail: through[k] ? `The Desk has ${k === 'TALLY' ? 'the Day Book' : 'statements'} up to ${nice(through[k]!)}.` : 'Nothing has been uploaded yet.',
    action: 'Upload it from the box on this page.', href: '/dashboard#weekly-uploads',
  }));
}

/**
 * The person's own calls come first (money and approvals for an admin, the weekly file), red before amber;
 * brand alerts follow, red before amber, and are capped so they never push the person's own calls off the list.
 */
export function rankDecisions(own: Decision[], brand: Decision[], max = 8, brandMax = 5): Decision[] {
  const red = (l: Decision[]) => [...l].sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'bad' ? -1 : 1));
  const mine = red(own).slice(0, max);
  return [...mine, ...red(brand).slice(0, Math.max(0, Math.min(own.length ? brandMax : max, max - mine.length)))];
}
