/**
 * The client's daily work log: what the Backbone team did for them, day by day. Built from the work entries the team
 * adds (approved ones only) and the marketplace cases shared with the brand (raised, each update marked for the client,
 * resolved). Never internal case notes. No database here, so it can be tested on its own.
 */
import { TEAMS, type Team } from '@/lib/clientWork';
import { clientUpdates, type CaseUpdate } from '@/lib/brandCases';

export type LogItem = { kind: 'work' | 'case'; title: string; detail: string; who: string | null; team: string };
export type LogDay = { day: string; items: LogItem[] };

type Work = { date: string; title: string; team: string; doneByName: string; count?: number | null };
type Case = { caseId: string; platform: string; subject: string; createdAt: Date | string; resolvedAt: Date | string | null; status: string; updates: unknown };

/** The India date (yyyy-MM-dd) of a moment. */
export const istDay = (t: Date | string) => new Date(new Date(t).getTime() + 330 * 60_000).toISOString().slice(0, 10);

/** Days from `from` (yyyy-MM-dd) on, newest first; each day's work first, then its case events. */
export function dailyLog(work: Work[], cases: Case[], from: string): LogDay[] {
  const days = new Map<string, LogItem[]>();
  const add = (day: string, item: LogItem) => { if (day >= from) (days.get(day) ?? days.set(day, []).get(day)!).push(item); };
  for (const w of work) add(w.date, { kind: 'work', title: w.title, detail: TEAMS[w.team as Team] ?? w.team, who: w.doneByName || null, team: w.team });
  for (const c of cases) {
    const ref = `${c.platform} case ${c.caseId}`;
    add(istDay(c.createdAt), { kind: 'case', title: `Raised a case with ${c.platform}: ${c.subject}`, detail: ref, who: null, team: 'OPERATIONS' });
    for (const u of clientUpdates((c.updates as CaseUpdate[]) ?? [])) add(istDay(u.at), { kind: 'case', title: u.text, detail: `Update on ${ref}`, who: u.byName || null, team: 'OPERATIONS' });
    if (c.resolvedAt) add(istDay(c.resolvedAt), { kind: 'case', title: `Case resolved: ${c.subject}`, detail: ref, who: null, team: 'OPERATIONS' });
  }
  return [...days.entries()].sort((a, b) => b[0].localeCompare(a[0]))
    .map(([day, items]) => ({ day, items: [...items.filter((i) => i.kind === 'work'), ...items.filter((i) => i.kind === 'case')] }));
}

/** The first day of a window of `n` days ending today (India time). */
export const windowStart = (n: number, now = new Date()) => istDay(new Date(now.getTime() - (n - 1) * 864e5));
