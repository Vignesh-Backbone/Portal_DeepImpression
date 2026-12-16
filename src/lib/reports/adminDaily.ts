/**
 * The admins' daily attendance + task report, emailed on working days at 10:30 (morning) and 19:30 (evening) IST.
 * Morning: who is in, who is not, who is on leave, and what is due today. Evening: hours worked and what got done.
 */
import { startOfTodayIST } from '@/lib/taskFinish';
import { STAFF } from '@/lib/staff';
import { prisma } from '@/lib/prisma';
import { getHolidayKeySet } from '@/lib/holidaysDb';
import { calculateCompletedMinutes, formatWorkedTime, getISTDateString, getISTMidnight, type AttendanceSession } from '@/lib/attendance';

export type Slot = 'morning' | 'evening';
const FINISHED = ['DONE', 'CLOSED', 'VERIFIED'];
const DAY = 86_400_000;

const istTime = (d: Date) => d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface PersonRow {
  name: string;
  designation: string | null;
  state: 'in' | 'out' | 'leave' | 'missing' | 'anywhere';
  firstIn: string | null;
  lastOut: string | null;
  workedMins: number;
  notice: string | null;
  finishedToday: string[];
  dueToday: string[];
  overdue: number;
  inProgress: number;
  open: number;
}

/** Plain words for a person's attendance at the time of the report. */
export function attendanceText(r: PersonRow, slot: Slot): string {
  if (r.state === 'leave') return 'On leave';
  if (r.state === 'anywhere' && !r.firstIn) return 'Works from anywhere';
  if (!r.firstIn) return slot === 'morning' ? 'Not clocked in yet' : 'Did not clock in';
  if (r.state === 'in') return `In since ${r.firstIn} · ${formatWorkedTime(r.workedMins)}`;
  return `${r.firstIn}–${r.lastOut ?? '?'} · ${formatWorkedTime(r.workedMins)}`;
}

export async function buildAdminReport(slot: Slot, now: Date = new Date()) {
  const dayStart = getISTMidnight(now);
  const dayEnd = new Date(dayStart.getTime() + DAY);
  const taskFrom = startOfTodayIST(now), taskTo = new Date(taskFrom.getTime() + DAY); // midnight to midnight, India
  const today = getISTDateString(now);
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  if (weekday === 0) return { skipped: 'Sunday' as const };
  const holidays = await getHolidayKeySet(dayStart, dayStart);
  if (holidays.has(today)) return { skipped: 'holiday' as const };

  const people = await prisma.user.findMany({
    where: { isActive: true, ...STAFF },
    select: { id: true, name: true, designation: true, attendanceMode: true, role: true, email: true },
    orderBy: { name: 'asc' },
  });
  const ids = people.map((p) => p.id);
  const notDeleted = { deletedAt: { isSet: false } };

  const [attendance, leaves, notices, openTasks, finished] = await Promise.all([
    prisma.attendance.findMany({ where: { date: dayStart, userId: { in: ids } }, include: { sessions: { orderBy: { clockIn: 'asc' } } } }),
    prisma.leave.findMany({ where: { status: 'APPROVED', userId: { in: ids }, fromDate: { lt: dayEnd }, toDate: { gte: new Date(dayStart.getTime() - DAY / 2) } }, select: { userId: true, fromDate: true, toDate: true } }),
    prisma.attendanceNotice.findMany({ where: { date: dayStart, isActive: true, userId: { in: ids } }, select: { userId: true, type: true, expectedTime: true } }),
    prisma.task.findMany({
      where: { ...notDeleted, assigneeId: { in: ids }, status: { notIn: FINISHED as never } },
      select: { assigneeId: true, title: true, humanId: true, status: true, dueDate: true },
    }),
    prisma.task.findMany({
      where: { ...notDeleted, OR: [{ doneAt: { gte: taskFrom, lt: taskTo } }, { closedAt: { gte: taskFrom, lt: taskTo } }] },
      select: { assigneeId: true, doneById: true, title: true, humanId: true },
    }),
  ]);

  const onLeave = new Set(leaves.filter((l) => getISTDateString(l.fromDate) <= today && getISTDateString(l.toDate) >= today).map((l) => l.userId));
  const rows: PersonRow[] = people.map((p) => {
    const a = attendance.find((x) => x.userId === p.id);
    const sessions = (a?.sessions ?? []) as unknown as AttendanceSession[];
    const open = sessions.find((s) => !s.clockOut);
    const worked = calculateCompletedMinutes(sessions) + (open ? Math.max(0, Math.round((now.getTime() - new Date(open.clockIn).getTime()) / 60_000)) : 0);
    const lastOut = [...sessions].reverse().find((s) => s.clockOut)?.clockOut;
    const n = notices.find((x) => x.userId === p.id);
    const mine = openTasks.filter((t) => t.assigneeId === p.id);
    return {
      name: p.name,
      designation: p.designation,
      state: onLeave.has(p.id) ? 'leave' : open ? 'in' : sessions.length ? 'out' : p.attendanceMode === 'ANYWHERE' ? 'anywhere' : 'missing',
      firstIn: sessions[0] ? istTime(new Date(sessions[0].clockIn)) : null,
      lastOut: lastOut ? istTime(new Date(lastOut)) : null,
      workedMins: worked,
      notice: n ? `${n.type === 'LEAVING_EARLY' ? 'Leaving early' : 'Coming late'} · ${n.expectedTime}` : null,
      finishedToday: finished.filter((t) => t.doneById === p.id || t.assigneeId === p.id).map((t) => `${t.humanId} ${t.title}`),
      dueToday: mine.filter((t) => t.dueDate && getISTDateString(t.dueDate) === today).map((t) => `${t.humanId} ${t.title}`),
      overdue: mine.filter((t) => t.dueDate && t.dueDate < taskFrom).length,
      inProgress: mine.filter((t) => t.status === 'IN_PROGRESS').length,
      open: mine.length,
    };
  });

  const counts = {
    in: rows.filter((r) => r.state === 'in' || r.state === 'out').length,
    missing: rows.filter((r) => r.state === 'missing').length,
    leave: rows.filter((r) => r.state === 'leave').length,
    finished: finished.length,
    dueToday: rows.reduce((n, r) => n + r.dueToday.length, 0),
    overdue: rows.reduce((n, r) => n + r.overdue, 0),
  };
  const dateLabel = new Date(`${today}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const subject = slot === 'morning'
    ? `Morning report · ${dateLabel}: ${counts.in} in, ${counts.missing} not in yet, ${counts.leave} on leave`
    : `Evening report · ${dateLabel}: ${counts.finished} tasks done, ${counts.in} worked today`;

  return {
    skipped: null,
    subject,
    html: renderHtml(slot, dateLabel, rows, counts),
    recipients: people.filter((p) => p.role === 'ADMIN' && p.email).map((p) => p.email),
    counts,
  };
}

function chip(label: string, value: number, color: string) {
  return `<td style="padding:10px 14px;background:#fafafa;border-radius:10px;text-align:center"><div style="font-size:22px;font-weight:700;color:${color}">${value}</div><div style="font-size:11px;color:#71717a">${label}</div></td>`;
}

function list(items: string[], max = 4) {
  if (!items.length) return '<span style="color:#a1a1aa">—</span>';
  const shown = items.slice(0, max).map((t) => `<div>• ${esc(t)}</div>`).join('');
  return shown + (items.length > max ? `<div style="color:#a1a1aa">+${items.length - max} more</div>` : '');
}

function renderHtml(slot: Slot, dateLabel: string, rows: PersonRow[], c: { in: number; missing: number; leave: number; finished: number; dueToday: number; overdue: number }) {
  const base = (process.env.NEXTAUTH_URL ?? 'https://app.backboneindia.com').replace(/\/$/, '');
  const stateColor: Record<PersonRow['state'], string> = { in: '#059669', out: '#2563eb', leave: '#db2777', missing: '#dc2626', anywhere: '#71717a' };
  const td = 'padding:8px 10px;border-bottom:1px solid #f4f4f5;vertical-align:top;font-size:13px';
  const th = 'padding:8px 10px;text-align:left;font-size:11px;color:#71717a;text-transform:uppercase;letter-spacing:.05em;border-bottom:1px solid #e4e4e7';

  const attendanceRows = rows.map((r) => `<tr>
    <td style="${td}"><b>${esc(r.name)}</b>${r.designation ? `<div style="color:#a1a1aa;font-size:11px">${esc(r.designation)}</div>` : ''}</td>
    <td style="${td};color:${stateColor[r.state]}">${esc(attendanceText(r, slot))}${r.notice ? `<div style="color:#b45309;font-size:11px">${esc(r.notice)}</div>` : ''}</td>
  </tr>`).join('');

  const taskRows = rows.filter((r) => r.open || r.finishedToday.length).map((r) => slot === 'morning' ? `<tr>
    <td style="${td}"><b>${esc(r.name)}</b></td>
    <td style="${td}">${list(r.dueToday)}</td>
    <td style="${td};text-align:center;${r.overdue ? 'color:#dc2626;font-weight:700' : 'color:#a1a1aa'}">${r.overdue}</td>
    <td style="${td};text-align:center">${r.inProgress}/${r.open}</td>
  </tr>` : `<tr>
    <td style="${td}"><b>${esc(r.name)}</b></td>
    <td style="${td}">${list(r.finishedToday)}</td>
    <td style="${td}">${list(r.dueToday, 3)}</td>
    <td style="${td};text-align:center;${r.overdue ? 'color:#dc2626;font-weight:700' : 'color:#a1a1aa'}">${r.overdue}</td>
  </tr>`).join('') || `<tr><td style="${td};color:#a1a1aa" colspan="4">No open or finished tasks today.</td></tr>`;

  const taskHead = slot === 'morning'
    ? `<th style="${th}">Person</th><th style="${th}">Due today</th><th style="${th};text-align:center">Overdue</th><th style="${th};text-align:center">In progress / open</th>`
    : `<th style="${th}">Person</th><th style="${th}">Finished today</th><th style="${th}">Still due today</th><th style="${th};text-align:center">Overdue</th>`;

  return `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:680px;margin:0 auto;color:#18181b">
  <div style="background:linear-gradient(135deg,#2B246D,#c026d3);border-radius:14px 14px 0 0;padding:18px 22px;color:#fff">
    <div style="font-size:11px;font-weight:700;letter-spacing:.12em;opacity:.85">DEEP IMPRESSION · ${slot === 'morning' ? 'MORNING' : 'EVENING'} REPORT</div>
    <div style="font-size:20px;font-weight:700;margin-top:4px">${esc(dateLabel)}</div>
  </div>
  <div style="border:1px solid #e4e4e7;border-top:0;border-radius:0 0 14px 14px;padding:18px 22px">
    <table role="presentation" cellspacing="6" style="width:100%;border-collapse:separate"><tr>
      ${chip(slot === 'morning' ? 'In so far' : 'Worked today', c.in, '#059669')}
      ${chip(slot === 'morning' ? 'Not in yet' : 'Did not clock in', c.missing, '#dc2626')}
      ${chip('On leave', c.leave, '#db2777')}
      ${slot === 'morning' ? chip('Due today', c.dueToday, '#7c3aed') : chip('Tasks done', c.finished, '#7c3aed')}
      ${chip('Overdue', c.overdue, '#ea580c')}
    </tr></table>

    <h3 style="font-size:15px;margin:18px 0 6px">Attendance</h3>
    <table role="presentation" style="width:100%;border-collapse:collapse"><tr><th style="${th}">Person</th><th style="${th}">${slot === 'morning' ? 'Right now' : 'Today'}</th></tr>${attendanceRows}</table>

    <h3 style="font-size:15px;margin:22px 0 6px">${slot === 'morning' ? "Today's tasks" : 'What got done'}</h3>
    <table role="presentation" style="width:100%;border-collapse:collapse"><tr>${taskHead}</tr>${taskRows}</table>

    <p style="margin:22px 0 0"><a href="${base}/attendance/team" style="display:inline-block;background:#2B246D;color:#fff;text-decoration:none;font-weight:600;padding:10px 16px;border-radius:10px">Open Team Time</a>
    <a href="${base}/tasks" style="display:inline-block;margin-left:8px;color:#2B246D;text-decoration:none;font-weight:600;padding:10px 6px">Task Board →</a></p>
    <p style="margin:16px 0 0;font-size:11px;color:#a1a1aa">Sent to admins on working days at 10:30 am and 7:30 pm. Times are India time.</p>
  </div>
</div>`;
}
