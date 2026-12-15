// Meeting minutes (MOM) from Fathom and Wispr Flow: which client or sales lead a meeting belongs to, and where each
// action point stands. Pure rules only, so they can be tested; the routes do the reading and writing.

export type MeetingKind = 'CLIENT' | 'PROSPECT' | 'INTERNAL';
export interface MeetingItem { text: string; owner: string | null; momId: string | null }
export type ItemState = 'DONE' | 'IN_PROGRESS' | 'OPEN' | 'NO_TASK';

export const ITEM_STATE_TEXT: Record<ItemState, string> = { DONE: 'Done', IN_PROGRESS: 'In progress', OPEN: 'To do', NO_TASK: 'Not a task yet' };

/** A task's status as the action point's state. */
export function itemState(taskStatus: string | null | undefined): ItemState {
  if (!taskStatus) return 'NO_TASK';
  if (taskStatus === 'DONE' || taskStatus === 'CLOSED' || taskStatus === 'VERIFIED') return 'DONE';
  if (taskStatus === 'TO_DO' || taskStatus === 'BACKLOG') return 'OPEN';
  return 'IN_PROGRESS';
}

const FREE_MAIL = new Set(['gmail.com', 'yahoo.com', 'yahoo.co.in', 'hotmail.com', 'outlook.com', 'live.com', 'icloud.com', 'rediffmail.com', 'proton.me', 'protonmail.com']);
const norm = (s: string | null | undefined) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const domainOf = (email: string) => (email.toLowerCase().split('@')[1] ?? '').trim();
/** Does the text contain this name as whole words? Names under 4 letters never match (too many false hits). */
const hasName = (text: string, name: string) => { const n = norm(name); return n.length >= 3 && ` ${norm(text)} `.includes(` ${n} `); };
/** "DH" for Double Horse: the initials of a name of two or more words, written in capitals as a word of their own. */
const hasInitials = (text: string, name: string) => {
  const words = norm(name).split(' ').filter(Boolean);
  if (words.length < 2) return false;
  const ini = words.map((w) => w[0]).join('').toUpperCase();
  return new RegExp(`(^|[^A-Za-z0-9])${ini}([^A-Za-z0-9]|$)`).test(text);
};

export interface ClientRef { id: string; names: string[]; emails: string[] }
export interface LeadRef { id: string; name: string; company: string | null; email: string | null; stage: string }

/**
 * The client a meeting is about: a client email among the guests first (exact address, or the same company domain),
 * then the longest client or brand name in the meeting title. null when nothing matches.
 */
export function matchClient(title: string, guestEmails: string[], clients: ClientRef[]): string | null {
  const emails = guestEmails.map((e) => e.toLowerCase().trim()).filter(Boolean);
  const domains = new Set(emails.map(domainOf).filter((d) => d && !FREE_MAIL.has(d)));
  for (const c of clients) {
    for (const e of c.emails) {
      const em = e.toLowerCase().trim();
      if (!em) continue;
      if (emails.includes(em)) return c.id;
      const d = domainOf(em);
      if (d && !FREE_MAIL.has(d) && domains.has(d)) return c.id;
    }
  }
  let best = 0, id: string | null = null;
  for (const c of clients) for (const n of c.names) if (hasName(title, n) && norm(n).length > best) { best = norm(n).length; id = c.id; }
  if (id) return id;
  for (const c of clients) for (const n of c.names) if (hasInitials(title, n)) return c.id;
  return null;
}

/** The open sales lead a meeting is with: a guest's email (exact, or same company domain), else the company or name in the title. */
export function matchLead(title: string, guestEmails: string[], leads: LeadRef[]): string | null {
  const open = leads.filter((l) => l.stage !== 'WON' && l.stage !== 'LOST');
  const emails = guestEmails.map((e) => e.toLowerCase().trim()).filter(Boolean);
  const domains = new Set(emails.map(domainOf).filter((d) => d && !FREE_MAIL.has(d)));
  for (const l of open) {
    const em = (l.email ?? '').toLowerCase().trim();
    if (em && emails.includes(em)) return l.id;
    const d = em ? domainOf(em) : '';
    if (d && !FREE_MAIL.has(d) && domains.has(d)) return l.id;
  }
  let best = 0, id: string | null = null;
  for (const l of open) for (const n of [l.company, l.name]) if (n && norm(n).length >= 4 && hasName(title, n) && norm(n).length > best) { best = norm(n).length; id = l.id; }
  return id;
}

/** A client wins over a lead (a lead that became a client is a client now); neither is an internal meeting. */
export const kindOf = (clientId: string | null, leadId: string | null): MeetingKind => (clientId ? 'CLIENT' : leadId ? 'PROSPECT' : 'INTERNAL');

/**
 * Two recordings that start within minutes of each other: the same meeting recorded by two people? Same title, unless
 * it is a made-up one ("Impromptu Google Meet Meeting"), and not with entirely different outside guests.
 */
export function sameMeeting(a: { title: string; attendees: string | null }, b: { title: string; attendees: string | null }): boolean {
  if (!norm(a.title) || norm(a.title) !== norm(b.title) || /^(impromptu|meeting$|untitled)/.test(norm(a.title))) return false;
  const people = (s: string | null) => String(s ?? '').split(',').map(norm).filter(Boolean);
  const x = people(a.attendees), y = people(b.attendees);
  return !x.length || !y.length || x.some((n) => y.includes(n));
}

/** The text logged on the lead in the Sales Funnel for a prospect meeting. */
export function leadActivityText(m: { title: string; summary: string | null; items: MeetingItem[]; link: string | null }, url: string): string {
  const parts = [`Meeting: ${m.title}`];
  if (m.summary) parts.push(m.summary.length > 1500 ? `${m.summary.slice(0, 1500)}…` : m.summary);
  if (m.items.length) parts.push(`Action points:\n${m.items.slice(0, 15).map((i) => `• ${i.text}${i.owner ? ` (${i.owner})` : ''}`).join('\n')}`);
  parts.push(`Full minutes: ${url}`);
  return parts.join('\n\n').slice(0, 4000);
}

/** Turns markdown from Fathom into plain text that reads well on a page. */
export const plainText = (md: string | null | undefined) => String(md ?? '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/^#{1,6}\s*/gm, '')
  .replace(/\*\*([^*]+)\*\*/g, '$1')
  .replace(/\n{3,}/g, '\n\n')
  .trim();
