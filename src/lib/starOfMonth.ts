/**
 * Star of the Month (Vineeth, 16 Dec 2026): 50 points target against achievement, 30 tasks on time, 20 wins (12 for
 * brands, 8 for Backbone). Pure, so it can be tested; starOfMonthServer.ts reads the figures.
 *
 *   Target, KAMs: each brand they lead counts the same: sales against the plan for the days gone, at most 100%. The plan
 *     is the one the brand approved in Planning (27 Dec 2026); without one, the brand's plan sheet. No plan counts 0.
 *   Target, everyone else: the share of the tasks due so far this month that got done by the month's end.
 *   On time: tasks finished by their due day, out of those finished plus those overdue. So leaving work open costs points.
 *   Brand wins: half for how many (full at 2), half for their value against the month's best.
 *   Backbone wins: full at 2.
 *   To qualify: at least 5 tasks due. A tie goes to fewer overdue tasks.
 */
import { dayKey } from '@/lib/taskGrid';
import { isFinished, type ScoreTask } from '@/lib/taskScore';

export const WEIGHTS = { target: 50, onTime: 30, brandWins: 12, ownWins: 8 } as const;
export const MIN_DUE = 5;
const FULL_WINS = 2;
/** The first month that can have a winner: the sales plans start then. Months before it are a trial. */
export const FIRST_MONTH = '2027-01';

/** Top management: they review and confirm, and never compete (Vineeth, Arun, Anju, Waseem). */
export const STAR_JUDGES: ReadonlySet<string> = new Set(['cmx9vaffz0000qt851pq2qa1v', 'cbsdang7pee2e9bgyb6iohs97', 'c493nlazeaubf233ra73l5a5o', 'ctyoulvxxqoct8mrrpau0zcu8']);
const ADVISER = 'cmxfm3hf80001iz2wm4l2cweo';   // Prejith: does not compete and does not judge
/** Judges, Prejith and anyone in the Management department do not compete. */
export const competes = (u: { id: string; department?: string | null }) => !STAR_JUDGES.has(u.id) && u.id !== ADVISER && !/^management$/i.test((u.department ?? '').trim());

export interface BrandTarget { name: string; share: number | null; pace: number }
export interface StarInput {
  id: string; name: string; avatarUrl: string | null;
  /** The brands they lead that have sales figures; empty for people who are not KAMs. */
  brands: BrandTarget[];
  due: number; dueDone: number; onTime: number; late: number; overdue: number;
  brandWins: number; brandValue: number; ownWins: number;
  /** Due dates this person moved on their own tasks: shown to the judges, not scored. */
  datesMoved: number;
}
export interface StarScore extends StarInput {
  points: { target: number; onTime: number; brandWins: number; ownWins: number; total: number };
  targetPct: number; onTimePct: number; noPlan: number;
  qualified: boolean; rank: number; why: string;
}

/** A person's tasks in a month, as they stood at its end: work finished later does not change a closed month. */
export function monthTasks(tasks: ScoreTask[], id: string, from: string, to: string, today: string) {
  const r = { due: 0, dueDone: 0, onTime: 0, late: 0, overdue: 0 };
  for (const t of tasks) {
    if (!t.ownerIds.includes(id) || !t.dueDate) continue;
    const due = dayKey(t.dueDate), done = isFinished(t.status) && t.completedAt ? dayKey(t.completedAt) : null;
    const finished = (!!done && done <= to) || (!done && !!t.partDoneIds?.includes(id));
    if (done && done >= from && done <= to) { if (done <= due) r.onTime++; else r.late++; }
    if (due < from || due > to) continue;
    if (finished) { r.due++; r.dueDone++; }
    else if (due < today) { r.due++; r.overdue++; }   // not due yet, or due today: not counted against anyone
  }
  return r;
}

const pct = (v: number) => Math.round(v * 100);
const one = (v: number) => Math.round(v * 10) / 10;
export const rupees = (v: number) => (v >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const s = (n: number) => (n === 1 ? '' : 's');

/** How much of the month has sales figures, 0 to 1: portals report late, and days not in yet are not held against anyone. */
export const dataPace = (lastDate: string, from: string, to: string) => (lastDate < from ? 0 : lastDate >= to ? 1 : +lastDate.slice(8) / +to.slice(8));

/** How far a brand is with its plan, for the days that have gone: 1 = on plan or better. */
export const brandShare = (b: BrandTarget) => (b.share == null || b.pace <= 0 ? 0 : Math.min(1, b.share / b.pace));

export function scoreStars(people: StarInput[]): StarScore[] {
  const best = Math.max(0, ...people.map((p) => p.brandValue));
  const rows = people.map((p) => {
    const kam = p.brands.length > 0;
    const target = kam ? p.brands.reduce((t, b) => t + brandShare(b), 0) / p.brands.length : p.due ? p.dueDone / p.due : 0;
    const counted = p.onTime + p.late + p.overdue, onTime = counted ? p.onTime / counted : 0;
    const brandWins = (Math.min(1, p.brandWins / FULL_WINS) + (best > 0 ? p.brandValue / best : 0)) / 2, ownWins = Math.min(1, p.ownWins / FULL_WINS);
    const points = { target: one(target * WEIGHTS.target), onTime: one(onTime * WEIGHTS.onTime), brandWins: one(brandWins * WEIGHTS.brandWins), ownWins: one(ownWins * WEIGHTS.ownWins), total: 0 };
    points.total = one(points.target + points.onTime + points.brandWins + points.ownWins);
    const noPlan = p.brands.filter((b) => b.share == null).length;
    const why = [
      kam ? `${pct(target)}% of sales target across ${p.brands.length} brand${s(p.brands.length)}${noPlan ? ` (${noPlan} with no plan entered)` : ''}` : `${p.dueDone} of ${p.due} planned tasks done`,
      `${p.onTime} of ${counted} task${s(counted)} on time${p.overdue ? `, ${p.overdue} left overdue` : ''}`,
      p.brandWins ? `${p.brandWins} win${s(p.brandWins)} for brands${p.brandValue ? ` worth ${rupees(p.brandValue)}` : ''}` : 'no brand wins',
      p.ownWins ? `${p.ownWins} win${s(p.ownWins)} for Backbone` : '',
    ].filter(Boolean).join('; ');
    return { ...p, points, targetPct: pct(target), onTimePct: pct(onTime), noPlan, qualified: p.due >= MIN_DUE && points.total > 0, rank: 0, why };
  }).sort((a, b) => Number(b.qualified) - Number(a.qualified) || b.points.total - a.points.total || a.overdue - b.overdue || b.onTime - a.onTime || a.name.localeCompare(b.name));
  let rank = 0, prev = '';
  return rows.map((r, i) => {
    if (!r.qualified) return r;
    const key = `${r.points.total}|${r.overdue}|${r.onTime}`;
    if (key !== prev) { rank = i + 1; prev = key; }
    return { ...r, rank };
  });
}

export const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export const monthEnd = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10);
export const monthBefore = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 2, 1)).toISOString().slice(0, 7);
export const monthTitle = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Why a month cannot be confirmed with this person, or null when it can. */
export function confirmProblem(a: { month: string; today: string; winnerId: string; reason: string; scores: StarScore[]; already: boolean }): string | null {
  if (a.already) return 'This month already has its Star.';
  if (a.month < FIRST_MONTH) return `${monthTitle(a.month)} is a trial month. The first Star is for ${monthTitle(FIRST_MONTH)}.`;
  if (a.today <= monthEnd(a.month)) return 'The month is not over yet.';
  const w = a.scores.find((x) => x.id === a.winnerId);
  if (!w) return 'Pick one of the people on the list.';
  if (w.rank !== 1 && a.reason.trim().length < 10) return 'Say why you chose someone other than the top scorer.';
  return null;
}
