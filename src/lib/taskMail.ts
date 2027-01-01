/**
 * Task updates from mail: when someone on the team sends a mail with info@backboneindia.com in To or CC, Desk reads it
 * and moves that person's own open tasks forward if the mail shows the work happened (a proposal sent, a file shared,
 * a client asked to approve). Pure: the prompt for the model and the checks on its answer. The sync
 * (taskMailSync.ts) reads the mails and writes the changes.
 *
 * Rules the checks enforce, whatever the model says:
 * - only tasks offered to it (the sender's own open tasks) can move;
 * - only forward, never back, and never to Closed (closing needs the time spent, which a mail does not say);
 * - only IN_PROGRESS, CLIENT_REVIEW or DONE;
 * - only when the model is sure and quotes the mail's own words as proof.
 */
import { correctionNotes, ownerNotes, wrongNamesake } from '@/lib/teamScope';
import { CASE_MAILBOX } from '@/lib/caseMail';
import { WIN_RULES, WINS_SCHEMA } from '@/lib/winCapture';
import { BRAND_ASKS_SCHEMA } from '@/lib/brandAsks';

export const TASK_MAIL_QUERY = (days: number) =>
  `{to:${CASE_MAILBOX} cc:${CASE_MAILBOX} from:${CASE_MAILBOX} deliveredto:${CASE_MAILBOX}} newer_than:${days}d`;

export const PIPELINE = ['TO_DO', 'IN_PROGRESS', 'INTERNAL_REVIEW', 'CLIENT_REVIEW', 'DONE', 'CLOSED'] as const;
export type TaskStatus = (typeof PIPELINE)[number];
export const MAIL_TARGETS = ['IN_PROGRESS', 'CLIENT_REVIEW', 'DONE'] as const;
export type MailTarget = (typeof MAIL_TARGETS)[number];

export const STATUS_WORDS: Record<TaskStatus, string> = {
  TO_DO: 'To Do', IN_PROGRESS: 'In Progress', INTERNAL_REVIEW: 'Internal Review', CLIENT_REVIEW: 'Client Review', DONE: 'Done', CLOSED: 'Closed',
};

export interface MailTask { id: string; humanId: string; title: string; description?: string | null; status: string; client?: string | null; due?: Date | null }
export interface MailForTasks { subject: string; fromName: string; to: string; cc: string; at: Date; body: string; files?: string[] }
export interface MailMove { taskId: string; status: MailTarget; evidence: string }

const rank = (s: string) => PIPELINE.indexOf(s as TaskStatus);

export const TASK_MAIL_SYSTEM = `You read one work mail sent by a member of an e-commerce agency's team, and that person's open tasks.
Decide which tasks, if any, the mail shows real progress on. Only report a task when the mail itself clearly shows the work in that task happened:
- DONE: the deliverable the task asks for was sent, shared, submitted, paid, filed or completed in this mail (e.g. the task "send the Bosch proposal" and the mail sends the proposal).
- CLIENT_REVIEW: the work was sent to the client or brand and the mail asks them to review, approve or confirm it.
- IN_PROGRESS: the mail shows the task was started but not finished (a first draft, a follow-up chasing someone, partial data).
A task with several separate items is DONE only if the mail covers every item; if it covers some, use IN_PROGRESS.
Do not guess from a similar brand or topic alone. A mail only discussing, planning or promising the work is not progress. Reminders, newsletters and automatic notifications are not progress.
For each task you report, copy the words from the mail that prove it (at most 200 characters) into evidence. Report nothing when unsure.

Separately, list NEW work the mail asks for or commits to that none of the listed open tasks already covers (new_tasks):
- only concrete work with a clear owner on the team: a team member asked to do something ("Anju, please share the A+ content by Friday"), or the sender committing to do something ("I will send the revised listing tomorrow");
- the owner must be one of the team members listed (by their email); the brand must be one of the brands listed, or empty when the work is for no brand;
- title: a short action, e.g. "Share Fulva A+ content"; due: the date the mail asks for as YYYY-MM-DD, or empty;
- copy the mail's own words that ask for the work into evidence;
- nothing for greetings, thanks, FYIs, newsletters, automatic notifications, or work that is already done in this very mail. At most 3. Report none when unsure.

${WIN_RULES}

Always answer by calling the report_progress tool exactly once, with empty lists when there is nothing to report. Do not answer in plain text.`;

const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

/** The user message for the model: the mail, then the tasks it may move. */
export function taskMailPrompt(mail: MailForTasks, tasks: MailTask[], ctx: { team?: { name: string; email: string }[]; brands?: string[]; corrections?: string[] } = {}): string {
  const body = mail.body.length > 6000 ? `${mail.body.slice(0, 6000)} …` : mail.body;
  const list = tasks.map((t) => [
    `- id ${t.id} (${t.humanId}) · now ${STATUS_WORDS[t.status as TaskStatus] ?? t.status}${t.client ? ` · client ${t.client}` : ''}${t.due ? ` · due ${day(t.due)}` : ''}`,
    `  ${t.title}`,
    t.description?.trim() ? `  ${t.description.trim().replace(/\s+/g, ' ').slice(0, 300)}` : '',
  ].filter(Boolean).join('\n')).join('\n');
  const team = ctx.team?.length ? `\n\nTeam members (owner for new tasks):\n${ctx.team.map((p) => `- ${p.name} <${p.email}>`).join('\n')}${ownerNotes(ctx.team)}${correctionNotes(ctx.corrections)}` : '';
  const brands = ctx.brands?.length ? `\n\nBrands:\n${ctx.brands.join(', ')}` : '';
  return `Mail sent ${day(mail.at)} by ${mail.fromName}\nTo: ${mail.to}\nCc: ${mail.cc}\nSubject: ${mail.subject}${mail.files?.length ? `\nFiles: ${mail.files.slice(0, 10).join(', ')}` : ''}\n\n${body}\n\nOpen tasks of ${mail.fromName}:\n${list || '(none)'}${team}${brands}`;
}

/** The tool the model answers through. */
export const REPORT_MOVES = {
  name: 'report_progress',
  description: 'Report the tasks this mail shows progress on, and any new work it asks for, and any wins for a brand. Empty lists when none.',
  input_schema: {
    type: 'object' as const,
    properties: {
      moves: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            taskId: { type: 'string', description: 'The task id from the list' },
            status: { type: 'string', enum: [...MAIL_TARGETS] },
            sure: { type: 'boolean', description: 'true only when the mail leaves no doubt' },
            evidence: { type: 'string', description: 'The mail\'s own words that prove it' },
          },
          required: ['taskId', 'status', 'sure', 'evidence'],
        },
      },
      new_tasks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Short action, e.g. "Share Fulva A+ content"' },
            details: { type: 'string', description: 'One or two lines on what is needed' },
            owner: { type: 'string', description: 'Email of the team member who must do it (from the team list)' },
            brand: { type: 'string', description: 'Brand name from the brand list, or empty' },
            due: { type: 'string', description: 'YYYY-MM-DD, or empty' },
            sure: { type: 'boolean' },
            evidence: { type: 'string', description: 'The mail\'s own words that ask for this work' },
          },
          required: ['title', 'owner', 'sure', 'evidence'],
        },
      },
      wins: WINS_SCHEMA,
      brand_asks: BRAND_ASKS_SCHEMA,
    },
    required: ['moves'],
  },
};

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Keeps only the moves the rules allow: a listed task, a forward move to an allowed status, the model sure, and
 * evidence that really is in the mail. One move per task (the furthest).
 */
export function acceptMoves(raw: unknown, tasks: MailTask[], mailText: string): MailMove[] {
  const moves = (raw as { moves?: unknown })?.moves;
  if (!Array.isArray(moves)) return [];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const text = squash(mailText);
  const out = new Map<string, MailMove>();
  for (const m of moves as Record<string, unknown>[]) {
    const taskId = String(m?.taskId ?? ''), status = String(m?.status ?? ''), evidence = String(m?.evidence ?? '').trim();
    const task = byId.get(taskId);
    if (!task || m?.sure !== true || !(MAIL_TARGETS as readonly string[]).includes(status)) continue;
    if (rank(status) <= rank(task.status) || rank(task.status) < 0) continue;
    const proof = squash(evidence);
    if (proof.length < 8 || !text.includes(proof.slice(0, 120))) continue;
    const prev = out.get(taskId);
    if (!prev || rank(status) > rank(prev.status)) out.set(taskId, { taskId, status: status as MailTarget, evidence: evidence.slice(0, 200) });
  }
  return [...out.values()];
}

/** The note left on the task, so whoever owns it sees why it moved and can put it back. */
export const moveNote = (m: MailMove, from: string, mail: { subject: string; at: Date }) =>
  `Moved from ${STATUS_WORDS[from as TaskStatus] ?? from} to ${STATUS_WORDS[m.status]} by Desk, from the mail "${mail.subject}" (${day(mail.at)}, copied to info@): "${m.evidence}". If this is wrong, move it back.`;

export interface MailNewTask { title: string; details: string; ownerId: string; brand: string | null; due: Date | null; evidence: string }

const brandSquash = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Keeps only the new tasks the rules allow: the model sure, an owner who is on the team, evidence really in the mail,
 * a sensible title, a known brand (or none), not the same as a task the owner already has open. At most 3.
 */
export function acceptNewTasks(
  raw: unknown, ctx: { team: { id: string; email: string; name?: string | null }[]; brands: string[]; mailText: string; openTitles: Map<string, string[]>; now?: Date },
): MailNewTask[] {
  const list = (raw as { new_tasks?: unknown })?.new_tasks;
  if (!Array.isArray(list)) return [];
  const text = squash(ctx.mailText);
  const out: MailNewTask[] = [];
  const seen = new Set<string>();
  for (const t of list as Record<string, unknown>[]) {
    if (t?.sure !== true) continue;
    const title = String(t.title ?? '').trim().replace(/\s+/g, ' ');
    if (title.length < 4 || title.length > 200) continue;
    const owner = ctx.team.find((p) => p.email.toLowerCase() === String(t.owner ?? '').trim().toLowerCase());
    if (!owner || wrongNamesake(owner.name, `${t.title ?? ''} ${t.details ?? ''} ${t.evidence ?? ''}`)) continue;
    const evidence = String(t.evidence ?? '').trim();
    const proof = squash(evidence);
    if (proof.length < 8 || !text.includes(proof.slice(0, 120))) continue;
    const b = brandSquash(String(t.brand ?? ''));
    const brand = b ? ctx.brands.find((n) => brandSquash(n) === b) ?? null : null;
    if (b && !brand) continue; // a brand Desk does not know: leave it to a person
    const key = `${owner.id}:${squash(title)}`;
    if (seen.has(key) || (ctx.openTitles.get(owner.id) ?? []).some((o) => squash(o) === squash(title))) continue;
    seen.add(key);
    const m = String(t.due ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    let due: Date | null = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12, 30)) : null; // 6 PM India time
    if (due && (Number.isNaN(+due) || due < new Date((ctx.now ?? new Date()).getTime() - 86_400_000))) due = null;
    out.push({ title, details: String(t.details ?? '').trim().slice(0, 500), ownerId: owner.id, brand, due, evidence: evidence.slice(0, 300) });
    if (out.length === 3) break;
  }
  return out;
}
