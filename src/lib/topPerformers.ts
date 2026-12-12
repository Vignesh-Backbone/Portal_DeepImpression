// The Top performers wall on everyone's dashboard: who is doing best this week or this month, in five ways, and
// what the whole team got done. Only the best are named (never a bottom list); everyone also sees their own place.
// Pure rules here; /api/dashboard/top-performers does the reading.

export interface PerformerInput {
  id: string; name: string; avatarUrl: string | null;
  due: number; dueDone: number;          // tasks due in the period, and how many of those are finished
  completed: number; onTime: number; late: number;
  minutes: number; daysLogged: number;   // worked time from clock-ins, and the days with any clock-in
  valueInr: number; wins: number;        // approved money saved / extra sales for brands, in rupees, and how many
  momDone: number;                       // meeting action points finished
}

export type Board = 'star' | 'plan' | 'onTime' | 'hours' | 'value';
export interface Entry { id: string; name: string; avatarUrl: string | null; value: number; detail: string; rank: number }

/** Below these, a percentage says too little to rank on. */
export const MIN_DUE = 3;
export const MIN_FINISHED = 3;
const TOP = 5;

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const hrs = (m: number) => `${Math.floor(m / 60)}h ${m % 60}m`;
export const inr = (v: number) => (v >= 1e5 ? `₹${(v / 1e5).toFixed(1)} L` : `₹${Math.round(v).toLocaleString('en-IN')}`);

/** Rough rupee value of other currencies, only to put wins side by side (not for accounts). */
export const TO_INR: Record<string, number> = { INR: 1, AED: 22.7, SAR: 22.2, USD: 83.5 };
export const toInr = (amount: number, currency: string) => amount * (TO_INR[currency] ?? 0);

/**
 * The star of the period: points out of 100. Plan achieved 35, on time 25, brand value 20 (against the best on the
 * team), meeting action points 10, hours 10 (full at 40 hours a week). Quality of work weighs more than hours.
 */
export function starPoints(p: PerformerInput, best: { value: number }, weeks: number): number {
  const plan = p.due >= MIN_DUE ? p.dueDone / p.due : 0;
  const onTime = p.onTime + p.late >= MIN_FINISHED ? p.onTime / (p.onTime + p.late) : 0;
  const value = best.value > 0 ? p.valueInr / best.value : 0;
  const mom = Math.min(1, p.momDone / 5);
  const hours = Math.min(1, p.minutes / (40 * 60 * Math.max(1, weeks)));
  return Math.round(plan * 35 + onTime * 25 + value * 20 + mom * 10 + hours * 10);
}

function ranked(rows: { p: PerformerInput; value: number; tie: number; detail: string }[]): Entry[] {
  const sorted = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value || b.tie - a.tie || a.p.name.localeCompare(b.p.name));
  let rank = 0, prev = '';
  return sorted.map((r, i) => {
    const key = `${r.value}|${r.tie}`;
    if (key !== prev) { rank = i + 1; prev = key; }
    return { id: r.p.id, name: r.p.name, avatarUrl: r.p.avatarUrl, value: r.value, detail: r.detail, rank };
  });
}

/** Every board, best first, in full (the route keeps the top five and the viewer's own place). */
export function boards(people: PerformerInput[], weeks: number): Record<Board, Entry[]> {
  const best = { value: Math.max(0, ...people.map((p) => p.valueInr)) };
  return {
    star: ranked(people.map((p) => ({ p, value: starPoints(p, best, weeks), tie: p.completed, detail: `${p.dueDone}/${p.due} planned done · ${pct(p.onTime, p.onTime + p.late)}% on time` }))),
    plan: ranked(people.filter((p) => p.due >= MIN_DUE).map((p) => ({ p, value: pct(p.dueDone, p.due), tie: p.dueDone, detail: `${p.dueDone} of ${p.due} planned tasks done` }))),
    onTime: ranked(people.filter((p) => p.onTime + p.late >= MIN_FINISHED).map((p) => ({ p, value: pct(p.onTime, p.onTime + p.late), tie: p.onTime, detail: `${p.onTime} of ${p.onTime + p.late} finished by the due date` }))),
    hours: ranked(people.map((p) => ({ p, value: p.minutes, tie: p.daysLogged, detail: `${hrs(p.minutes)} over ${p.daysLogged} day${p.daysLogged === 1 ? '' : 's'}` }))),
    value: ranked(people.map((p) => ({ p, value: Math.round(p.valueInr), tie: p.wins, detail: `${inr(p.valueInr)} from ${p.wins} win${p.wins === 1 ? '' : 's'}` }))),
  };
}

export const top = (list: Entry[]) => list.filter((e) => e.rank <= TOP).slice(0, TOP + 2);

/** What the whole team got done in the period. */
export function teamTotals(people: PerformerInput[]) {
  const sum = (f: (p: PerformerInput) => number) => people.reduce((n, p) => n + f(p), 0);
  const due = sum((p) => p.due), dueDone = sum((p) => p.dueDone), onTime = sum((p) => p.onTime), late = sum((p) => p.late);
  return {
    planPct: due ? pct(dueDone, due) : null, due, dueDone,
    onTimePct: onTime + late ? pct(onTime, onTime + late) : null, completed: sum((p) => p.completed),
    hours: Math.round(sum((p) => p.minutes) / 60), valueInr: Math.round(sum((p) => p.valueInr)), wins: sum((p) => p.wins), momDone: sum((p) => p.momDone),
  };
}
