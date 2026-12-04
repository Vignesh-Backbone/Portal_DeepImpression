/**
 * "Ask the portal": turns a typed question into one of a few things the portal can answer
 * from its own data. No AI service involved - plain keyword matching, so it's instant and free.
 */

export type Intent = 'leave' | 'due' | 'overdue' | 'away' | 'hours' | 'holiday' | 'streak' | 'birthday';

const RULES: [Intent, RegExp][] = [
  ['overdue',  /\b(overdue|late tasks?|missed deadlines?|past due)\b/],
  ['due',      /\b(due|deadlines?|this week|my tasks?|what('?s| is) (on|next)|to ?do)\b/],
  ['leave',    /\b(leaves?|time off|holiday balance|balance|days? off left|casual|earned leave|sick leave)\b/],
  ['away',     /\b(away|who('?s| is) (off|out|on leave)|on leave today|absent today|out of office)\b/],
  ['hours',    /\b(hours?|clock(ed)? ?in|worked|timesheet|attendance today)\b/],
  ['holiday',  /\b(holidays?|next (off|holiday)|public holiday|festival)\b/],
  ['streak',   /\b(streak|pixel|team pet)\b/],
  ['birthday', /\b(birthdays?|bday|anniversar(y|ies))\b/],
];

/** The first matching intent, or null when the question is just a search. */
export function detectIntent(q: string): Intent | null {
  const s = q.toLowerCase().trim();
  if (s.length < 3) return null;
  // "leave balance" beats "who's on leave", and "who is on leave" beats plain "leave"
  if (/\b(who|anyone|team)\b/.test(s) && /\b(leave|off|away|out)\b/.test(s)) return 'away';
  for (const [intent, re] of RULES) if (re.test(s)) return intent;
  return null;
}

export const SUGGESTIONS: { q: string; intent: Intent }[] = [
  { q: 'How many leaves do I have left?', intent: 'leave' },
  { q: "What's due this week?", intent: 'due' },
  { q: 'Who is on leave today?', intent: 'away' },
  { q: 'How many hours have I worked today?', intent: 'hours' },
  { q: 'When is the next holiday?', intent: 'holiday' },
];

/** EARNED -> Earned, COMP_OFF -> Comp off */
export function prettyType(t: string): string {
  const s = t.toLowerCase().replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
