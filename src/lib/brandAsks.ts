/**
 * What a brand asks for, so none of it is dropped (Vineeth, 1 Jan 2027). Pure: the rules for the model, the checks
 * on its answer, and the words of the task. Two kinds:
 * - REQUEST: the brand asks for work and names nobody on the team. It goes to the brand's KAM.
 * - UPDATE: the brand asks where something stands ("any update on the A+ content?"). The KAM gets a short
 *   "Reply to <brand>" task, due the same working day, tied to the task it is about when there is one.
 * Requests that name a team member are already made into tasks for that person (taskTalk.ts new_tasks).
 */
import type { TalkLine } from '@/lib/taskTalk';

export type AskKind = 'REQUEST' | 'UPDATE';
export interface BrandAsk { kind: AskKind; title: string; aboutTaskId: string | null; evidence: string; by: string; at: Date }

export const BRAND_ASK_RULES = `Separately, list what the BRAND asked the agency for and nobody has dealt with yet (brand_asks). Only from lines marked (brand):
- REQUEST: the brand asks for work to be done and does not name or address any team member (work that names a team member goes in new_tasks, never here);
- UPDATE: the brand asks where something stands, for a status, a date or a reply ("any update on the A+ content?", "when will the shipment go?"). When it is about one of the listed open tasks, give that task's id in about_task;
- leave out anything a (team) line after it already answered or did, anything an open task listed already covers as a REQUEST, and greetings, thanks, "ok", FYIs and small talk;
- title: a short line saying what is wanted, e.g. "Update on the A+ content" or "Share December stock report"; copy the brand's own words into evidence. At most 2. Report none when unsure.`;

export const BRAND_ASKS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['REQUEST', 'UPDATE'] },
      title: { type: 'string', description: 'What the brand wants, in a few words' },
      about_task: { type: 'string', description: 'For UPDATE: the id of the listed task it is about, or empty' },
      sure: { type: 'boolean' },
      evidence: { type: 'string', description: 'The brand\'s own words' },
    },
    required: ['kind', 'title', 'sure', 'evidence'],
  },
} as const;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Keeps only what the rules allow: the model sure, the words really said by the brand (never by the team), a sensible
 * title, a known task when one is named, not a repeat of something already taken as a new task. At most 2.
 */
export function acceptBrandAsks(raw: unknown, ctx: { lines: TalkLine[]; taskIds: string[]; takenEvidence?: string[] }): BrandAsk[] {
  const list = (raw as { brand_asks?: unknown })?.brand_asks;
  if (!Array.isArray(list)) return [];
  const taken = (ctx.takenEvidence ?? []).map(squash).filter((t) => t.length >= 8);
  const out: BrandAsk[] = [], seen = new Set<string>();
  for (const a of list as Record<string, unknown>[]) {
    if (a?.sure !== true) continue;
    const kind = a.kind === 'UPDATE' ? 'UPDATE' : a.kind === 'REQUEST' ? 'REQUEST' : null;
    const title = String(a.title ?? '').trim().replace(/\s+/g, ' ');
    if (!kind || title.length < 4 || title.length > 160) continue;
    const evidence = String(a.evidence ?? '').trim(), proof = squash(evidence).slice(0, 120);
    if (proof.length < 8) continue;
    const line = ctx.lines.find((l) => squash(l.text).includes(proof));
    if (!line || line.team) continue; // only the brand's own words count
    if (taken.some((t) => t.includes(proof) || proof.includes(t)) || seen.has(squash(title))) continue;
    seen.add(squash(title));
    const about = String(a.about_task ?? '').trim();
    out.push({ kind, title, aboutTaskId: kind === 'UPDATE' && ctx.taskIds.includes(about) ? about : null, evidence: evidence.slice(0, 300), by: line.name, at: line.at });
    if (out.length === 2) break;
  }
  return out;
}

/** The task title the KAM sees. */
export const askTitle = (kind: AskKind, brand: string, title: string) =>
  (kind === 'UPDATE' ? `Reply to ${brand}: ${title}` : `${brand} asked: ${title}`).slice(0, 200);

/** An answer is owed the same day: 6 PM India time today, or tomorrow when that has passed. */
export function replyDue(now = new Date()): Date {
  const ist = new Date(now.getTime() + 5.5 * 3600e3);
  const due = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 12, 30));
  return due > now ? due : new Date(due.getTime() + 86_400_000);
}

/** What a client types in its own login: trimmed, one block of text, 5 to 600 characters. */
export function cleanAsk(raw: unknown): string | null {
  const t = String(raw ?? '').replace(/\s+/g, ' ').trim();
  return t.length >= 5 && t.length <= 600 ? t : null;
}
