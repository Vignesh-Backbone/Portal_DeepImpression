/**
 * Sales hints the rest of Desk already holds, turned into sales-funnel moves. No database here.
 *
 * Three kinds of hint:
 *  - INVITE   a calendar meeting with people from an outside company that is not a client or a partner → Meeting
 *  - PROPOSAL a task that says a proposal was sent (done) → Proposal
 *  - MINUTES  meeting minutes Desk could not tie to a client or a lead, about an outside brand → Meeting
 *
 *  - TASK     a task "meeting / call with <brand>" (Contacted while open, Meeting when done), a negotiation task
 *  - MAIL     a mail the team sent to an outside company about an intro, pricing or a partnership, or a brand's enquiry
 *
 * Desk adds or moves a deal by itself when the hints are clear: a guest's email ties a meeting to an open lead, or the
 * brand's own people are on an invite or mail whose title names them, or two different kinds of hint agree. When it
 * is not clear (one hint read from free text, an enquiry), it becomes a suggestion that Vineeth approves.
 */
import { brandKey, domainKey, findLead, type LeadLike } from './leadCapture';
import type { Stage } from './funnel';

export type SignalKind = 'INVITE' | 'PROPOSAL' | 'MINUTES' | 'TASK' | 'MAIL';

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
  /** clear on its own that this is a sale with this brand: the company's own people, named by the title or subject */
  strong: boolean;
  leadId: string | null;
}

export interface Known {
  leads: LeadLike[];
  /** client names, their brand names and contact emails: a client's meeting is not a sales lead */
  clients: { names: string[]; emails: string[] }[];
  /** company domains that are partners or marketplaces, never a lead (deepimpression.in, flipkart.com…) */
  partnerDomains?: string[];
  /** names of the team: "Meeting with Anju" or "Send proposal to Anju for review" is not a deal with Anju */
  people?: string[];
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

/** Is this "brand" one of these people? Their full name, first name, or first two names. */
export function isPerson(brand: string | null | undefined, people: string[] = []): boolean {
  const k = brandKey(brand);
  if (!k) return false;
  return people.some((p) => {
    const parts = p.trim().split(/\s+/), first = brandKey(parts[0]);
    return k === brandKey(p) || (first.length >= 3 && k === first) || (parts.length > 2 && k === brandKey(parts.slice(0, 2).join(' ')));
  });
}
/** The brand, unless it is really a person on the team. */
const real = (brand: string | null | undefined, known: Known): string | null => (brand && !isPerson(brand, known.people) ? brand : null);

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
  const fromTitle = real(brandInText(e.title), known);
  const onlyFree = outside.length > 0 && outside.every((g) => FREE.has(domainOf(g.email)));
  if (!companies.length && !(onlyFree && fromTitle)) return null; // only the team, or only partners and marketplaces
  if (isClient(fromTitle, outside.map((g) => g.email), known, e.title)) return null;
  const guest = companies[0] ?? outside[0];
  const dk = domainKey(guest.email);
  // the title's spelling of the company when it names it ("Backbone X krispino", "KDM | …"), else the title's brand, else the domain
  const named = real(titleWordsFor(e.title, dk), known);
  const brand = named ?? fromTitle ?? (dk ? dk.charAt(0).toUpperCase() + dk.slice(1) : null);
  if (!brand || !usableBrand(brand)) return null;
  const lead = leadFor(known.leads, brand, guest.email);
  const byMail = !!lead && !!lead.email && (lead.email.toLowerCase() === guest.email || (!!dk && domainKey(lead.email) === dk));
  return {
    ref: `cal:${e.id}`, kind: 'INVITE', brand, email: companies[0]?.email ?? null, stage: 'MEETING', at: e.start,
    text: `Meeting invite "${e.title}" on ${e.start.slice(0, 10)} with ${outside.map((g) => g.name || g.email).slice(0, 3).join(', ')}`,
    link: e.link ?? null, sure: byMail && lead!.stage !== 'WON' && lead!.stage !== 'LOST', strong: !!named && companies.length > 0, leadId: lead?.id ?? null,
  };
}

export interface TaskLike { id: string; humanId: string; title: string; description?: string | null; status: string; updatedAt: string }

const SENT = ['DONE', 'CLOSED', 'VERIFIED', 'CLIENT_REVIEW'];
const NEGOTIATION = /\b(negotiat\w*|revised (?:proposal|quote|quotation|commercials|pricing)|counter-?offer|final (?:commercials|pricing|quote))\b/i;

/**
 * A task that shows where a deal stands: a proposal sent ("Send proposal to Biji US", "Plan Sennheiser scope … and send
 * proposal" marked done) → Proposal; a negotiation done → Negotiation; "Meeting with Melting Aromas" → Contacted while
 * open, Meeting once done. Preparing a deck or reviewing prices is not a step the brand saw.
 */
export function taskSignal(t: TaskLike, known: Known, brands: string[] = []): Signal | null {
  const done = SENT.includes(t.status);
  let stage: Stage | null = null, kind: SignalKind = 'TASK';
  if (/\bproposal\b/i.test(t.title) && done && /\b(send|sent|email|mail|share|submit)/i.test(t.title)) { stage = 'PROPOSAL'; kind = 'PROPOSAL'; }
  else if (done && NEGOTIATION.test(t.title)) stage = 'NEGOTIATION';
  else if (/\b(meeting|call|intro(?:duction)?|discussion|demo)\s+with\b/i.test(t.title)) stage = done ? 'MEETING' : 'CONTACTED';
  if (!stage) return null;
  const brand = real(brandInText(t.title), known) ?? real(brandNamedIn(`${t.title} ${t.description ?? ''}`, brands), known);
  if (!brand || isClient(brand, [], known, t.title)) return null;
  const lead = leadFor(known.leads, brand);
  return {
    ref: `task:${t.id}${kind === 'TASK' ? `:${stage}` : ''}`, kind, brand, email: null, stage, at: t.updatedAt,
    text: `${t.humanId} "${t.title}"${done ? ' was marked done' : ' is planned'}`, link: `/tasks?task=${t.id}`, sure: false, strong: false, leadId: lead?.id ?? null,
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
  const brand = real(brandInText(m.title), known) ?? real(brandInText(purpose), known) ?? real(brandNamedIn(all, brands.filter((b) => !isPerson(b, known.people))), known) ?? m.items.map((i) => real(brandInText(i.text), known)).find(Boolean) ?? null;
  if (!brand || isClient(brand, [], known, m.title)) return null;
  const lead = leadFor(known.leads, brand);
  const said = /proposal/i.test(all) ? ' (a proposal is the next step)' : '';
  const stage: Stage = NEGOTIATION.test(all) ? 'NEGOTIATION' : 'MEETING';
  return {
    ref: `meeting:${m.id}`, kind: 'MINUTES', brand, email: null, stage, at: m.startAt ?? new Date().toISOString(),
    text: `Minutes "${m.title}"${m.startAt ? ` of ${m.startAt.slice(0, 10)}` : ''}${said}`, link: `/meetings?open=${m.id}`, sure: false, strong: false, leadId: lead?.id ?? null,
  };
}

export interface MailLike { id: string; threadId: string; at: string; subject: string; fromEmail: string; fromName?: string; to: string; cc: string; snippet?: string }

const OUT_WORDS = /\b(introduction|intro|partnership|collaborat\w*|onboarding|pricing|quote|quotation|commercials|pitch|meeting request|catch-?up|discussion|services)\b|backbone\s*(?:x|×|<>|&)\s*\w/i;
const IN_WORDS = /\b(enquiry|inquiry|interested in|looking for (?:an? )?(?:agency|partner|consultant)|your services|collaborat\w*|partnership|quote|quotation|pricing|proposal)\b/i;
/** Mails about buying from suppliers ("V008 | Manufacturer & Private Label Enquiry"), not selling to brands. */
const SOURCING = /\b(manufacturer|manufacturing|private label|supplier|sourcing|vendor registration|rfq)\b|^\s*V\d{2,4}\s*\|/i;
const addresses = (s: string) => (String(s || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).map((a) => a.toLowerCase());

/**
 * A mail with an outside company that is not a client, partner or marketplace: the team writing about an intro, pricing,
 * a partnership (Contacted; Negotiation for revised commercials), or a company's own enquiry (New lead). Proposal
 * mails are left to the proposal capture.
 */
export function mailSignal(m: MailLike, known: Known, team = 'backboneindia.com'): Signal | null {
  const partners = known.partnerDomains ?? PARTNER_DOMAINS;
  const from = m.fromEmail.toLowerCase();
  const fromTeam = from.endsWith(`@${team}`);
  const company = (a: string) => { const d = domainOf(a); return !!d && !a.endsWith(`@${team}`) && !FREE.has(d) && !isPartner(d, partners); };
  const subject = m.subject.replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '').trim();
  if (SOURCING.test(subject)) return null; // the team sourcing from manufacturers and suppliers: they sell to us, not a sale
  let who: string | undefined, stage: Stage;
  if (fromTeam) {
    if (!OUT_WORDS.test(subject) && !NEGOTIATION.test(subject)) return null;
    if (/\bproposal\b/i.test(subject) && !NEGOTIATION.test(subject)) return null; // the proposal capture handles these
    who = [...addresses(m.to), ...addresses(m.cc)].find(company);
    stage = NEGOTIATION.test(subject) ? 'NEGOTIATION' : 'CONTACTED';
  } else {
    if (!company(from) || !IN_WORDS.test(`${subject} ${m.snippet ?? ''}`)) return null;
    who = from;
    stage = 'NEW';
  }
  if (!who) return null;
  const emails = [who];
  if (isClient(null, emails, known, subject)) return null;
  const dk = domainKey(who);
  const named = real(titleWordsFor(subject, dk), known);
  const brand = named ?? real(brandInText(subject), known) ?? (dk ? dk.charAt(0).toUpperCase() + dk.slice(1) : null);
  if (!brand || !usableBrand(brand) || isClient(brand, emails, known)) return null;
  const lead = leadFor(known.leads, brand, who);
  const byMail = !!lead && !!lead.email && (lead.email.toLowerCase() === who || (!!dk && domainKey(lead.email) === dk));
  return {
    ref: `mail:${m.id}`, kind: 'MAIL', brand, email: who, stage, at: m.at,
    text: `${fromTeam ? 'Mail to' : 'Enquiry from'} ${who}: "${subject.slice(0, 120)}"`, link: null,
    sure: byMail && lead!.stage !== 'WON' && lead!.stage !== 'LOST', strong: fromTeam && !!named, leadId: lead?.id ?? null,
  };
}

export interface Suggestion {
  brand: string; brandKey: string; email: string | null; stage: Stage; leadId: string | null; signals: Signal[];
  /** clear enough for Desk to act without asking: one strong hint, or two different kinds of hint agreeing */
  strong: boolean;
}

/** One suggestion per brand: the furthest stage any hint shows, every hint kept as the reason. */
export function groupByBrand(signals: Signal[]): Suggestion[] {
  const by = new Map<string, Suggestion>();
  for (const s of signals) {
    const k = brandKey(s.brand);
    if (!k) continue;
    // a short name inside a longer one is the same brand ("Sennheiser" / "Sennheiser India")
    const key = [...by.keys()].find((x) => x === k || (Math.min(x.length, k.length) >= 5 && (x.includes(k) || k.includes(x)))) ?? k;
    const g = by.get(key) ?? { brand: s.brand, brandKey: key, email: null, stage: s.stage, leadId: null, signals: [], strong: false };
    g.signals.push(s);
    if (stageRank(s.stage) > stageRank(g.stage)) g.stage = s.stage;
    g.email ??= s.email;
    g.leadId ??= s.leadId;
    if (s.kind === 'INVITE' || /[A-Z]/.test(s.brand) && !/[A-Z]/.test(g.brand)) g.brand = s.brand; // the nicest spelling
    by.set(key, g);
  }
  for (const g of by.values()) g.strong = g.signals.some((s) => s.strong) || new Set(g.signals.map((s) => s.kind)).size >= 2;
  return [...by.values()];
}

/** Brands named in task titles and meeting titles: the list free-text minutes are checked against. */
export function brandsFrom(texts: string[]): string[] {
  return [...new Set(texts.map((t) => brandInText(t)).filter((b): b is string => !!b))];
}
