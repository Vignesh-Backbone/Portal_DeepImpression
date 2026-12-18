/**
 * Sales hints the rest of Desk already holds, turned into sales-funnel moves. No database here.
 *
 * Three kinds of hint:
 *  - INVITE   a calendar meeting with people from an outside company that is not a client or a partner → Meeting
 *  - PROPOSAL a task that says a proposal was sent (done) → Proposal
 *  - MINUTES  meeting minutes Desk could not tie to a client or a lead, about an outside brand → Meeting
 *
 * Desk only moves a lead by itself when it is sure: an existing open lead, matched by a guest's email or company
 * domain. Everything else (a new brand, a brand read from free text) becomes a suggestion that Vineeth approves.
 */
import { brandKey, domainKey, findLead, type LeadLike } from './leadCapture';
import type { Stage } from './funnel';

export type SignalKind = 'INVITE' | 'PROPOSAL' | 'MINUTES';

export interface Signal {
  /** where it came from, so the same hint is never counted twice: "cal:<event id>", "task:<id>", "meeting:<id>" */
  ref: string;
  kind: SignalKind;
  brand: string;
  email: string | null;
  stage: Stage;
  at: string;
  /** one plain line for the person approving it */
  text: string;
  link: string | null;
  /** matched an open lead by a guest's email or company domain: Desk may move it without asking */
  sure: boolean;
  leadId: string | null;
}

export interface Known {
  leads: LeadLike[];
  /** client names, their brand names and contact emails: a client's meeting is not a sales lead */
  clients: { names: string[]; emails: string[] }[];
  /** company domains that are partners or marketplaces, never a lead (deepimpression.in, flipkart.com…) */
  partnerDomains?: string[];
}

/** Partners, marketplaces and tools: their people join meetings, but they are not brands to sell to. */
export const PARTNER_DOMAINS = [
  'deepimpression.in', 'flipkart.com', 'amazon.com', 'amazon.in', 'amazon.ae', 'noon.com', 'meesho.com', 'myntra.com',
  'zepto.com', 'zeptonow.com', 'swiggy.in', 'blinkit.com', 'grofers.com', 'bigbasket.com', 'jiomart.com', 'google.com',
  'meta.com', 'fb.com', 'fathom.video', 'zoom.us', 'calendly.com', 'clicktech.in', 'cocoblu.in',
];

/** Names that are never a brand on their own: the team, partners, places, meeting words. */
const NOT_A_BRAND = new Set([
  'backbone', 'backboneconsultancy', 'bb', 'di', 'deepimpression', 'team', 'internal', 'weekly', 'review', 'meeting', 'call',
  'sync', 'discussion', 'mom', 'minutes', 'impromptu', 'googlemeet', 'googlemeetmeeting', 'zoom', 'amazon', 'flipkart',
  'noon', 'meesho', 'myntra', 'quickcommerce', 'ads', 'uk', 'us', 'uae', 'india', 'the', 'proposal', 'client', 'brand',
]);

const FREE = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'rediffmail.com', 'proton.me', 'protonmail.com', 'zoho.com']);
const domainOf = (email: string) => (email.toLowerCase().split('@')[1] ?? '').trim();
const isPartner = (domain: string, partners: string[]) => partners.some((p) => domain === p || domain.endsWith(`.${p}`));

/** A brand name worth suggesting: at least 3 letters, not one of the words above. */
export function usableBrand(name: string | null | undefined): string | null {
  const s = String(name ?? '').replace(/\s+/g, ' ').replace(/^[\s'"|:–\-.,]+|[\s'"|:–\-.,]+$/g, '').trim();
  const k = brandKey(s);
  if (k.length < 3 || NOT_A_BRAND.has(k)) return null;
  return s.slice(0, 80);
}

const CAP = "[A-Z0-9][\\w&'.-]*";
const NAME = `(${CAP}(?:\\s+${CAP}){0,3})`;

/**
 * The outside brand a short text names, or null. Reads "Backbone X Krispino", "Krispino x Backbone",
 * "MoM – Backbone X sennheiser – 16 Dec 2026", "Meeting with Melting Aromas (UK launch)", "Send proposal to Biji US",
 * "Email Melting Aromas proposal", "Plan Sennheiser scope", "launching Melting Aromas' brand".
 */
export function brandInText(text: string | null | undefined): string | null {
  let s = String(text ?? '').replace(/^\s*(mom|minutes|mo?m\s*-)\s*[–:-]\s*/i, '').replace(/\s[–-]\s\d{1,2}\s\w{3,9}\s\d{4}.*$/, '')
    .replace(/\s[–-]\s\d{4}-\d{2}-\d{2}.*$/, '').replace(/\(internal\)\s*/i, '').trim();
  const cut = (v: string) => v.split(/\s+(?:[|:–(-]|on|for|to|re|about|-)\s+|\s*[|:(–]/)[0];
  const tries: (RegExpMatchArray | null)[] = [
    s.match(/backbone(?:\s+consultancy)?\s*(?:x|×|<>|&|\|)\s+(.+)$/i),
    s.match(/^(.+?)\s+(?:x|×|<>)\s+backbone\b/i),
    s.match(/^(.+?)\s+-\s+backbone\s*$/i),
  ];
  for (const m of tries) { const b = m && usableBrand(cut(m[1])); if (b) return b; }
  s = s.replace(/\s+/g, ' ');
  const words: RegExp[] = [
    new RegExp(`(?:[Mm]eeting|[Cc]all|[Ii]ntro(?:duction)?|[Dd]iscussion|[Dd]emo|[Cc]atch-?up)\\s+with\\s+${NAME}`),
    new RegExp(`[Pp]roposal\\s+(?:to|for)\\s+${NAME}`),
    new RegExp(`(?:[Ee]mail|[Ss]end|[Ss]hare|[Mm]ail)\\s+(?:the\\s+)?${NAME}\\s+(?:a\\s+|the\\s+)?proposal`),
    new RegExp(`[Pp]lan\\s+${NAME}\\s+scope`),
    new RegExp(`[Ll]aunch(?:ing)?\\s+${NAME}(?:'s?|’s?)?\\s+(?:brand|products?|on|in)\\b`),
  ];
  for (const re of words) {
    const m = s.match(re);
    const b = m && usableBrand(m[1].replace(/(?:'s?|’s?)$/, ''));
    if (b) return b;
  }
  return null;
}

/** Does this text name one of these brands (as whole words)? The longest match wins. */
export function brandNamedIn(text: string, brands: string[]): string | null {
  const t = ` ${String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  let best: string | null = null;
  for (const b of brands) {
    const n = b.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (n.length >= 4 && t.includes(` ${n} `) && (!best || n.length > best.length)) best = b;
  }
  return best;
}

/** Is this brand (or this guest domain) already a client? Then it is account work, not a sale. */
export function isClient(brand: string | null, emails: string[], known: Known, title = ''): boolean {
  const bk = brandKey(brand);
  const dks = emails.map(domainKey).filter((k) => k.length >= 4);
  if (title && brandNamedIn(title, known.clients.flatMap((c) => c.names))) return true;
  if (dks.some((dk) => known.clients.some((c) => c.names.some((n) => brandKey(n) === dk)))) return true;
  const doms = new Set(emails.map(domainOf).filter((d) => d && !FREE.has(d)));
  return known.clients.some((c) =>
    c.names.some((n) => { const k = brandKey(n); return !!bk && k.length >= 3 && (k === bk || (Math.min(k.length, bk.length) >= 5 && (k.includes(bk) || bk.includes(k)))); })
    || c.emails.some((e) => { const d = domainOf(e); return !!d && !FREE.has(d) && doms.has(d); }));
}

const ORDER: Stage[] = ['NEW', 'CONTACTED', 'MEETING', 'PROPOSAL', 'NEGOTIATION', 'WON'];
export const stageRank = (s: string) => (s === 'LOST' ? -1 : ORDER.indexOf(s as Stage));
/** Where a lead goes after this hint: forward only, never back; a closed deal stays closed unless a person reopens it. */
export function stageAfter(current: string, hint: Stage): Stage | null {
  if (current === 'WON' || current === 'LOST') return null;
  return stageRank(hint) > stageRank(current) ? hint : null;
}

export interface CalendarEvent {
  id: string; title: string; start: string; guests: { email: string; name?: string | null }[]; link?: string | null;
  /** one of a repeating series (a weekly review): an ongoing relationship, not a new sale */
  recurring?: boolean;
}

/** The words of a title that spell this company domain: "KDM | Exploring…" + kdmindia.in → "KDM"; "… Precot - Backbone" + precot.com → "Precot". */
export function titleWordsFor(title: string, dk: string): string | null {
  if (!dk) return null;
  const words = title.split(/[^A-Za-z0-9&'.-]+/).filter(Boolean);
  for (let n = 3; n >= 1; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const w = words.slice(i, i + n).join(' ');
      const k = brandKey(w);
      if (k.length >= 3 && (k === dk || (dk.startsWith(k) && k.length >= 3) || (k.length >= 5 && k.includes(dk) && n === 1)) && usableBrand(w)) return usableBrand(w);
    }
  }
  return null;
}

/** The lead for a brand: findLead, or a lead whose own name holds the brand ("Prima Donna (Precot)" for Precot). */
export function leadFor<T extends LeadLike>(leads: T[], brand: string, email?: string | null): T | null {
  const hit = findLead(leads, { brand, email });
  if (hit) return hit;
  const k = brandKey(brand);
  if (k.length < 4) return null;
  return leads.find((l) => brandKey(l.name).includes(k) && l.stage !== 'WON' && l.stage !== 'LOST') ?? null;
}

/** A calendar meeting with someone from an outside company: a sales hint, unless that company is a client or partner. */
export function inviteSignal(e: CalendarEvent, known: Known, team = 'backboneindia.com'): Signal | null {
  if (e.recurring) return null;
  const partners = known.partnerDomains ?? PARTNER_DOMAINS;
  const outside = e.guests.map((g) => ({ ...g, email: g.email.toLowerCase().trim() }))
    .filter((g) => g.email && !g.email.endsWith(`@${team}`) && !g.email.endsWith('resource.calendar.google.com'));
  const companies = outside.filter((g) => { const d = domainOf(g.email); return d && !FREE.has(d) && !isPartner(d, partners); });
  const fromTitle = brandInText(e.title);
  const onlyFree = outside.length > 0 && outside.every((g) => FREE.has(domainOf(g.email)));
  if (!companies.length && !(onlyFree && fromTitle)) return null; // only the team, or only partners and marketplaces
  if (isClient(fromTitle, outside.map((g) => g.email), known, e.title)) return null;
  const guest = companies[0] ?? outside[0];
  const dk = domainKey(guest.email);
  // the title's spelling of the company when it names it ("Backbone X krispino", "KDM | …"), else the title's brand, else the domain
  const brand = titleWordsFor(e.title, dk) ?? fromTitle ?? (dk ? dk.charAt(0).toUpperCase() + dk.slice(1) : null);
  if (!brand || !usableBrand(brand)) return null;
  const lead = leadFor(known.leads, brand, guest.email);
  const byMail = !!lead && !!lead.email && (lead.email.toLowerCase() === guest.email || (!!dk && domainKey(lead.email) === dk));
  return {
    ref: `cal:${e.id}`, kind: 'INVITE', brand, email: companies[0]?.email ?? null, stage: 'MEETING', at: e.start,
    text: `Meeting invite "${e.title}" on ${e.start.slice(0, 10)} with ${outside.map((g) => g.name || g.email).slice(0, 3).join(', ')}`,
    link: e.link ?? null, sure: byMail && lead!.stage !== 'WON' && lead!.stage !== 'LOST', leadId: lead?.id ?? null,
  };
}

export interface TaskLike { id: string; humanId: string; title: string; description?: string | null; status: string; updatedAt: string }

const SENT = ['DONE', 'CLOSED', 'VERIFIED', 'CLIENT_REVIEW'];
/** A task that says a proposal was sent: "Send proposal to Biji US" marked Done, "(Internal) Plan Sennheiser scope … and send proposal" Done. */
export function taskSignal(t: TaskLike, known: Known, brands: string[] = []): Signal | null {
  if (!/\bproposal\b/i.test(t.title) || !SENT.includes(t.status)) return null;
  if (!/\b(send|sent|email|mail|share|submit)/i.test(t.title)) return null; // "prepare the deck", "review pricing" are not the sending
  const brand = brandInText(t.title) ?? brandNamedIn(`${t.title} ${t.description ?? ''}`, brands);
  if (!brand || isClient(brand, [], known)) return null;
  const lead = leadFor(known.leads, brand);
  return {
    ref: `task:${t.id}`, kind: 'PROPOSAL', brand, email: null, stage: 'PROPOSAL', at: t.updatedAt,
    text: `${t.humanId} "${t.title}" was marked done`, link: `/tasks?task=${t.id}`, sure: false, leadId: lead?.id ?? null,
  };
}

export interface MinutesLike { id: string; title: string; summary: string | null; items: { text: string }[]; startAt: string | null; attendees: string | null }

/** Words that make minutes look like a sale: a pitch, a launch, pricing, a proposal, onboarding a new brand. */
const SALES_WORDS = /\b(proposal|pitch|pricing|commercials?|quote|launch(?:ing)?|onboard(?:ing)?|scope|retainer|exploring|go-?to-?market|gtm|partnership|engagement|services?)\b/i;

/** Minutes Desk did not tie to a client or lead, about an outside brand and sounding like a sale. */
export function minutesSignal(m: MinutesLike, known: Known, brands: string[] = []): Signal | null {
  const all = [m.title, m.summary ?? '', ...m.items.map((i) => i.text)].join('\n');
  if (!SALES_WORDS.test(all)) return null;
  const purpose = (m.summary ?? '').split('\n').slice(0, 4).join(' ');
  const brand = brandInText(m.title) ?? brandInText(purpose) ?? brandNamedIn(all, brands) ?? m.items.map((i) => brandInText(i.text)).find(Boolean) ?? null;
  if (!brand || isClient(brand, [], known, m.title)) return null;
  const lead = leadFor(known.leads, brand);
  const said = /proposal/i.test(all) ? ' (a proposal is the next step)' : '';
  return {
    ref: `meeting:${m.id}`, kind: 'MINUTES', brand, email: null, stage: 'MEETING', at: m.startAt ?? new Date().toISOString(),
    text: `Minutes "${m.title}"${m.startAt ? ` of ${m.startAt.slice(0, 10)}` : ''}${said}`, link: `/meetings?open=${m.id}`, sure: false, leadId: lead?.id ?? null,
  };
}

export interface Suggestion { brand: string; brandKey: string; email: string | null; stage: Stage; leadId: string | null; signals: Signal[] }

/** One suggestion per brand: the furthest stage any hint shows, every hint kept as the reason. */
export function groupByBrand(signals: Signal[]): Suggestion[] {
  const by = new Map<string, Suggestion>();
  for (const s of signals) {
    const k = brandKey(s.brand);
    if (!k) continue;
    // a short name inside a longer one is the same brand ("Sennheiser" / "Sennheiser India")
    const key = [...by.keys()].find((x) => x === k || (Math.min(x.length, k.length) >= 5 && (x.includes(k) || k.includes(x)))) ?? k;
    const g = by.get(key) ?? { brand: s.brand, brandKey: key, email: null, stage: s.stage, leadId: null, signals: [] };
    g.signals.push(s);
    if (stageRank(s.stage) > stageRank(g.stage)) g.stage = s.stage;
    g.email ??= s.email;
    g.leadId ??= s.leadId;
    if (s.kind === 'INVITE' || /[A-Z]/.test(s.brand) && !/[A-Z]/.test(g.brand)) g.brand = s.brand; // the nicest spelling
    by.set(key, g);
  }
  return [...by.values()];
}

/** Brands named in task titles and meeting titles: the list free-text minutes are checked against. */
export function brandsFrom(texts: string[]): string[] {
  return [...new Set(texts.map((t) => brandInText(t)).filter((b): b is string => !!b))];
}
