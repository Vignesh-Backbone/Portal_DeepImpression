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

export interface NextStep { text: string; owner: string | null }

const GROUP = /\b(team|both|all|everyone|together)\b/i;
/** "Vineeth (Backbone)", "Mohd Waseem", "Krispino Team": one to four capitalised words, never the start of a sentence. */
const OWNER = /^((?:[A-Z][\w.'’-]*|&|and)(?:\s+(?:[A-Z][\w.'’-]*|&|and)){0,3}(?:\s*\([^)]*\))?)\s*:\s+(\S.*)$/;

/**
 * The "Next Steps" list of a Fathom summary, for when Fathom sends no action points of its own. Two layouts:
 * "- Name: do this", and "- Name:" with that person's steps indented below. The list ends at the next heading.
 */
export function nextSteps(summary: string | null | undefined): NextStep[] {
  const lines = plainText(summary).replace(/`/g, '').split('\n');
  const at = lines.findIndex((l) => /^\s*(next steps|action items)\s*:?\s*$/i.test(l));
  if (at < 0) return [];
  const out: NextStep[] = [];
  let head: { owner: string; indent: number } | null = null;
  for (const line of lines.slice(at + 1)) {
    if (!line.trim()) continue;
    const b = line.match(/^(\s*)(?:[-*•]|\d+[.)])\s+(.*\S)\s*$/);
    if (!b) break;
    const indent = b[1].length, body = b[2];
    if (head && indent <= head.indent) head = null;
    if (!head && /:$/.test(body)) { head = { owner: body.slice(0, -1).trim(), indent }; continue; }
    const named = !head || GROUP.test(head.owner) ? body.match(OWNER) : null;
    out.push({ text: (named ? named[2] : body).slice(0, 2000), owner: (named ? named[1] : head?.owner ?? null)?.slice(0, 120) ?? null });
  }
  return out.slice(0, 100);
}

const nameWords = (s: string) => norm(s).split(' ').filter((w) => w && !['mohd', 'md', 'mr', 'ms', 'mrs'].includes(w));

/**
 * The one team member a next step names, or null when that is not certain: a group, someone marked as from elsewhere
 * ("Ravi (Krispino)"), a name two people share, or a first name an outside guest has too.
 */
export function stepOwner<T extends { name: string | null }>(owner: string | null, staff: T[], guests: string | null): T | null {
  const from = owner?.match(/\(([^)]*)\)/)?.[1];
  if (!owner || (from && !/^(backbone\b.*|bb)$/i.test(from.trim()))) return null;
  const [first, ...rest] = nameWords(owner.replace(/\([^)]*\)/g, ''));
  if (!first || first.length < 3 || String(guests ?? '').split(',').some((g) => nameWords(g)[0] === first)) return null;
  const hits = staff.filter((s) => {
    const [f, ...others] = nameWords(s.name ?? '');
    return f === first && rest.every((w) => others.some((o) => o === w || (o.length === 1 && w.startsWith(o))));
  });
  return hits.length === 1 ? hits[0] : null;
}
