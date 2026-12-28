// Beebi, the Desk assistant. It answers only from what Desk shows the person asking: every read goes through
// Desk's own API with their sign-in, so it sees exactly what their screens show and nothing more.
// Pure rules here (which views exist, how big a read may be); /api/beebi does the talking.

/** Each view is one Desk screen's data, read the same way the screen reads it. */
export const VIEWS = {
  my_tasks:          { path: '/api/tasks', fixed: { myTasks: 'true', limit: '60' }, args: ['status', 'dueRange', 'search'], about: 'Tasks assigned to or shared with me. dueRange: overdue | this_week. status: e.g. TODO, IN_PROGRESS, DONE.' },
  task_scoreboard:   { path: '/api/tasks/scoreboard', fixed: {}, args: ['period'], about: 'Task Scoreboard: plan vs achieved, on time, overdue. period: week | month.' },
  top_performers:    { path: '/api/dashboard/top-performers', fixed: {}, args: ['period'], about: 'Top performers wall. period: week | lastWeek | month | lastMonth.' },
  dashboard:         { path: '/api/dashboard/overview', fixed: {}, args: [], about: 'My dashboard numbers: open, due this week, overdue, closed.' },
  attendance_month:  { path: '/api/attendance/me', fixed: {}, args: ['year', 'month'], about: 'My attendance for a month. month is 0-11.' },
  attendance_today:  { path: '/api/attendance/today', fixed: {}, args: [], about: 'My clock-in today.' },
  my_leaves:         { path: '/api/leaves', fixed: { limit: '25' }, args: ['status'], about: 'My leave requests.' },
  leave_balance:     { path: '/api/leaves/balance', fixed: {}, args: [], about: 'My leave balance.' },
  upcoming_leaves:   { path: '/api/dashboard/upcoming-leaves', fixed: {}, args: [], about: 'Who is on leave soon.' },
  holidays:          { path: '/api/holidays', fixed: {}, args: ['year'], about: 'Company holidays.' },
  announcements:     { path: '/api/announcements', fixed: {}, args: [], about: 'Announcements.' },
  meetings:          { path: '/api/meetings', fixed: {}, args: ['client', 'kind'], about: 'Meeting minutes (MOM) I can see, with action points. kind: CLIENT | PROSPECT | INTERNAL.' },
  clients:           { path: '/api/clients', fixed: {}, args: [], about: 'Clients (brands) I can see.' },
  cases:             { path: '/api/cases', fixed: { open: '1' }, args: ['clientId'], about: 'Open cases for my brands.' },
  my_decisions:      { path: '/api/me/decisions', fixed: {}, args: [], about: 'Approvals and decisions waiting on me.' },
  people:            { path: '/api/employees/list', fixed: {}, args: [], about: 'Team members (ids and names), to pick who a new task is for.' },
} as const;
export type View = keyof typeof VIEWS;

/** Daily limit per person, and the caps that keep each answer cheap. */
export const DAILY_QUESTIONS = 40;
export const MAX_READS = 4;           // reads per question
export const MAX_HISTORY = 6;         // earlier messages sent with a question
export const MAX_READ_CHARS = 6000;   // one read, after trimming
const MAX_LIST = 40, MAX_TEXT = 280;
const DROP = new Set(['avatarUrl', 'image', 'logoUrl', 'photoUrl', 'passwordHash', 'token', 'tempPassword', 'participants', 'history', 'sessions', 'raw', 'html']);

/** The Desk address for a view, with only its allowed arguments. Null when the view is unknown. */
export function viewUrl(view: string, args: Record<string, unknown> = {}): string | null {
  const v = (VIEWS as Record<string, (typeof VIEWS)[View]>)[view];
  if (!v) return null;
  const q = new URLSearchParams(v.fixed as Record<string, string>);
  for (const k of v.args) {
    const val = args[k];
    if (val !== undefined && val !== null && String(val).trim()) q.set(k, String(val).trim().slice(0, 80));
  }
  const s = q.toString();
  return s ? `${v.path}?${s}` : v.path;
}

function slim(x: unknown, depth = 0): unknown {
  if (x === null || x === undefined || x === '') return undefined;
  if (typeof x === 'string') return x.length > MAX_TEXT ? `${x.slice(0, MAX_TEXT)}…` : x;
  if (typeof x !== 'object') return x;
  if (depth > 5) return '…';
  if (Array.isArray(x)) {
    const items = x.slice(0, MAX_LIST).map((i) => slim(i, depth + 1)).filter((i) => i !== undefined);
    return x.length > MAX_LIST ? [...items, `…and ${x.length - MAX_LIST} more`] : items;
  }
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(x)) {
    if (DROP.has(k)) continue;
    const s = slim(val, depth + 1);
    if (s !== undefined && !(Array.isArray(s) && !s.length)) out[k] = s;
  }
  return out;
}

/** A screen's data cut down for Beebi: no pictures or empty fields, short text, at most 40 rows, a size cap. */
export function trimRead(body: unknown): string {
  const data = body && typeof body === 'object' && 'data' in body ? (body as { data: unknown }).data : body;
  const s = JSON.stringify(slim(data) ?? null);
  return s.length > MAX_READ_CHARS ? `${s.slice(0, MAX_READ_CHARS)}… (cut short; ask a narrower question)` : s;
}

export interface ChatTurn { role: 'user' | 'assistant'; text: string }

/** The last few turns, starting with a question, each kept short. */
export function recentTurns(turns: ChatTurn[]): ChatTurn[] {
  const ok = turns.filter((t) => (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string' && t.text.trim());
  let last = ok.slice(-MAX_HISTORY);
  while (last.length && last[0].role !== 'user') last = last.slice(1);
  return last.map((t) => ({ role: t.role, text: t.text.slice(0, 1500) }));
}

export const BEEBI_SYSTEM = `You are Beebi, the assistant inside Backbone Desk, the team portal of Backbone (an e-commerce consultancy).
Answer only from Desk data you read with the read_desk tool. It shows exactly what this person's Desk screens show.
If the answer is not in Desk, say you can only answer about what is in Desk; do not guess or use outside knowledge.
Read only the views you need, usually one. Keep answers short: a few lines or a small list, plain words, numbers as Desk shows them.
Never invent tasks, names, dates or figures. Dates are in India time.`;
