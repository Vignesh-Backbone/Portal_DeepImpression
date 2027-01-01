/**
 * Task updates from conversations: WhatsApp brand groups (the Mail Log sheet's WhatsApp log), Desk chat, and mails
 * a brand sends to info@. Pure helpers: who a mail is addressed to, which team member a WhatsApp name is, the prompt
 * for the model and the lines it reads. The sync (taskTalkSync.ts, taskMailSync.ts) reads and writes.
 *
 * The model answers through the same tool as mail (REPORT_MOVES in taskMail.ts), and its answer goes through the
 * same checks (acceptMoves, acceptNewTasks): forward moves only, evidence quoted from the conversation itself.
 */
import { correctionNotes, ownerNotes, wrongNamesake } from '@/lib/teamScope';
import { WIN_RULES } from '@/lib/winCapture';
import { BRAND_ASK_RULES } from '@/lib/brandAsks';
import { STATUS_WORDS, type MailTask, type TaskStatus } from '@/lib/taskMail';

export interface TeamPerson { id: string; name: string | null; email: string }
export interface TalkLine { at: Date; name: string; userId: string | null; team: boolean; text: string; mentions?: string[] }

/** Common words in names that say nothing about who someone is. */
const STOP = new Set(['mohd', 'md', 'mohammed', 'mohammad', 'muhammad', 'mr', 'mrs', 'ms', 'sir', 'madam', 'team', 'the']);
const tokens = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((t) => t.length >= 3 && !STOP.has(t));

/**
 * The team member a display name (WhatsApp, a greeting) is, or null when it is not clear. Two shared name words are
 * enough; one is enough only when it is that person's first name and no one else on the team shares it.
 */
export function matchTeamName(name: string, team: TeamPerson[]): string | null {
  const want = tokens(name);
  if (!want.length) return null;
  const scored = team.map((p) => {
    const mine = tokens(p.name ?? '');
    const shared = mine.filter((t) => want.includes(t));
    return { p, score: shared.length, first: mine[0] && shared.includes(mine[0]) };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  const top = scored[0];
  if (scored.filter((x) => x.score === top.score).length > 1) return null;
  if (top.score >= 2) return top.p.id;
  return top.first ? top.p.id : null;
}

/** Digits of a WhatsApp sender ID ("203637871628340@lid"), as a mention writes it. */
export const waId = (v: string) => v.split('@')[0].replace(/\D/g, '');

/**
 * WhatsApp writes a mention as the person's ID ("@59640066904195 pls share the PDF"). Puts the name there instead, so
 * a reader knows who was asked, and lists the team members mentioned. IDs no one has written under stay "@someone".
 */
export function nameMentions(text: string, people: Map<string, { name: string; userId: string | null }>): { text: string; mentions: string[] } {
  const mentions: string[] = [];
  const named = text.replace(/@(\d{8,})/g, (_, id: string) => {
    const p = people.get(id);
    if (p?.userId && !mentions.includes(p.userId)) mentions.push(p.userId);
    return p ? `@${p.name} (${p.userId ? 'team' : 'not team'})` : '@someone';
  });
  return { text: named, mentions };
}

/** The name in a mail's greeting ("Hi Waseem,", "Dear Keerthi"), or null ("Dear Sir/Madam", "Hi team"). */
export function greetingName(body: string): string | null {
  const m = body.slice(0, 400).match(/^\s*(?:hi|hello|dear|hey|good\s+(?:morning|afternoon|evening))\s+((?:[A-Za-z]+\s*){1,2})/im);
  if (!m) return null;
  const name = m[1].replace(/\b(bhai|ji|sir|madam|team|all)\b/gi, '').trim();
  return tokens(name).length ? name : null;
}

const addrs = (s: string) => (s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).map((a) => a.toLowerCase());

/**
 * Who should answer a mail a brand sent: the team member it greets by name, else the first team member in To, else
 * the brand's KAM. Null when none of those is on the team.
 */
export function replyOwner(mail: { to: string; body: string }, team: TeamPerson[], kamId: string | null, mailbox: string): string | null {
  const g = greetingName(mail.body);
  const byName = g && !wrongNamesake(g, mail.body) ? matchTeamName(g, team) : null;
  if (byName) return byName;
  for (const a of addrs(mail.to)) {
    if (a === mailbox) continue;
    const p = team.find((t) => t.email.toLowerCase() === a);
    if (p) return p.id;
  }
  return kamId && team.some((t) => t.id === kamId) ? kamId : null;
}

/** The Gmail thread a "Reply:" task was made for (its description links to the mail). */
export const threadOf = (description: string | null | undefined) => description?.match(/#all\/([0-9a-f]{10,})/i)?.[1] ?? null;
export const threadLink = (mailbox: string, threadId: string) => `https://mail.google.com/mail/?authuser=${mailbox}#all/${threadId}`;

/** Mail Desk should not answer with a task: no-reply senders and Amazon case mails (Cases makes those tasks). */
export const noReplyNeeded = (fromEmail: string, subject: string) =>
  /no-?reply|donotreply|do-not-reply|mailer-daemon|notification/i.test(fromEmail) || /\[CASE\s*#?\s*\d{6,13}\]/i.test(subject);

const FREE_MAIL = new Set(['gmail.com', 'yahoo.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'rediffmail.com', 'protonmail.com']);

export interface BrandRule { clientId: string; name: string; domains: string[]; words: string[]; kamId: string | null }

/** The brand a mail is about: a sender or recipient on the brand's mail domain, else the brand's name in the subject. */
export function brandOfMail(mail: { fromEmail: string; to: string; cc: string; subject: string }, rules: BrandRule[]): BrandRule | null {
  const all = [mail.fromEmail, ...addrs(mail.to), ...addrs(mail.cc)];
  for (const r of rules) {
    if (r.domains.some((d) => !FREE_MAIL.has(d) && all.some((a) => a.endsWith(`@${d}`) || a.endsWith(`.${d}`)))) return r;
  }
  const subj = ` ${mail.subject.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  for (const r of rules) {
    if (r.words.some((w) => w.length >= 3 && subj.includes(` ${w.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `))) return r;
  }
  return null;
}

export const domainOf = (email: string | null | undefined) => (email?.toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})$/)?.[1]) ?? null;
export const websiteDomain = (url: string | null | undefined) => url?.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0] || null;

export const TALK_SYSTEM = `You read part of a work conversation at an e-commerce agency: a WhatsApp group with a brand (client), the agency's own team chat, or a mail a brand sent. Lines marked (team) are the agency's staff; (brand) lines are the client's people. You also get open tasks.
Decide which tasks, if any, the conversation shows real progress on. Only report a task when the conversation itself clearly shows the work in that task happened:
- DONE: the deliverable the task asks for was sent, shared, submitted, uploaded, fixed or completed (e.g. "uploaded the new images", "PO dispatched, POD attached"), or the brand approved or accepted work the task was waiting on.
- CLIENT_REVIEW: the work was sent to the brand and the team asks them to review, approve or confirm it.
- IN_PROGRESS: the work was clearly started but is not finished.
A task with several separate items is DONE only if every item is covered. Do not guess from a similar brand or topic alone. Talking about, planning or promising the work is not progress. Greetings, "ok", "noted" and meeting links are not progress.
For each task you report, copy the words from the conversation that prove it (at most 200 characters, one line, without the name or time) into evidence. Report nothing when unsure.

Separately, list NEW work (new_tasks) that someone clearly asked a team member to do, or a team member clearly committed to, that no listed open task already covers:
- the owner must be one of the team members listed (by their email); an @name marked (team) in a message is who it asks; when no team member is named or clearly addressed, leave it out;
- the brand must be one of the brands listed, or empty;
- title: a short action, e.g. "Share Fulva A+ content"; due: the date asked for as YYYY-MM-DD, or empty;
- copy the words that ask for the work into evidence;
- nothing for greetings, thanks, FYIs, questions already answered in the conversation, or work already done in it. At most 3. Report none when unsure.

${BRAND_ASK_RULES}

${WIN_RULES}

Always answer by calling the report_progress tool exactly once, with empty lists when there is nothing to report. Do not answer in plain text.`;

const when = (d: Date) => d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

/** One line per message, text on one line, as the model reads it (and as evidence is checked against). */
export const lineText = (l: TalkLine) => `[${when(l.at)}] ${l.name} (${l.team ? 'team' : 'brand'}): ${l.text.replace(/\s+/g, ' ').trim().slice(0, 1200)}`;

export function talkPrompt(where: string, lines: TalkLine[], tasks: MailTask[], ctx: { team: { name: string; email: string }[]; brands: string[]; corrections?: string[] }): string {
  const list = tasks.map((t) => [
    `- id ${t.id} (${t.humanId}) · now ${STATUS_WORDS[t.status as TaskStatus] ?? t.status}${t.client ? ` · client ${t.client}` : ''}${t.due ? ` · due ${day(t.due)}` : ''}`,
    `  ${t.title}`,
    t.description?.trim() ? `  ${t.description.trim().replace(/\s+/g, ' ').slice(0, 300)}` : '',
  ].filter(Boolean).join('\n')).join('\n');
  return `${where}\n\n${lines.map(lineText).join('\n')}\n\nOpen tasks:\n${list || '(none)'}\n\nTeam members (owner for new tasks):\n${ctx.team.map((p) => `- ${p.name} <${p.email}>`).join('\n')}${ownerNotes(ctx.team)}${correctionNotes(ctx.corrections)}\n\nBrands:\n${ctx.brands.join(', ')}`;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The line a piece of evidence was copied from (its author did the work, or asked for it). */
export function lineOf(evidence: string, lines: TalkLine[]): TalkLine | null {
  const e = squash(evidence).slice(0, 120);
  if (e.length < 8) return null;
  return lines.find((l) => squash(l.text).includes(e)) ?? null;
}

/** Splits messages into chunks of at most `size`, keeping each chunk's messages together in time order. */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
