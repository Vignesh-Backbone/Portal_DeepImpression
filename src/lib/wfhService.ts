import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { getHolidayKeySet } from '@/lib/holidaysDb';
import { calculateWorkingDays } from '@/lib/utils';
import { countWorkingDaysInRange } from '@/lib/payroll';
import { dateKeyOf } from '@/lib/timeline';
import {
  CHANGE_LABEL, checkLeaveChange, checkWfhRequest, remainingParts, todayKeyIST, workingDaysIn,
  type ChangeKind, type KeyRange,
} from '@/lib/wfh';

// Database side of work-from-home requests and changes to an approved leave. Every function returns either
// { error, status } (to be sent as is) or { data }. Only the routes know about HTTP.

export type Fail = { error: string; status: number };
const fail = (error: string, status = 400): Fail => ({ error, status });
const toDate = (key: string) => new Date(`${key}T00:00:00Z`);
const rangeOf = (r: { fromDate: Date; toDate: Date }): KeyRange => ({ from: dateKeyOf(r.fromDate), to: dateKeyOf(r.toDate) });
const fmt = (k: string) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtRange = (r: KeyRange) => (r.from === r.to ? fmt(r.from) : `${fmt(r.from)} – ${fmt(r.to)}`);

async function tellAdmins(type: 'LEAVE_APPLIED', title: string, body: string) {
  const admins = await prisma.user.findMany({ where: { role: 'ADMIN', isActive: true }, select: { id: true } });
  await Promise.all(admins.map((a) => createNotification(a.id, type, title, body, '/approvals?tab=wfh')));
}

const MIN_REASON = 5;
const reasonError = (reason: string) => (reason.trim().length < MIN_REASON ? `Say briefly why (at least ${MIN_REASON} characters).` : null);

// ── Asking for work from home ─────────────────────────────────────────────────

export async function createWfhRequest(user: { id: string; name: string }, range: KeyRange, reason: string) {
  const bad = checkWfhRequest(range, todayKeyIST()) ?? reasonError(reason);
  if (bad) return fail(bad);
  const from = toDate(range.from), to = toDate(range.to);

  const days = workingDaysIn(range, await getHolidayKeySet(from, to));
  if (days === 0) return fail('Those days are all Sundays or company holidays, so there is nothing to ask for.');

  const [leave, wfh] = await Promise.all([
    prisma.leave.findFirst({ where: { userId: user.id, status: { in: ['PENDING', 'APPROVED'] }, fromDate: { lte: to }, toDate: { gte: from } } }),
    prisma.wfhRequest.findFirst({ where: { userId: user.id, status: { in: ['PENDING', 'APPROVED'] }, fromDate: { lte: to }, toDate: { gte: from } } }),
  ]);
  if (leave) return fail('You have leave on some of those days. To work from home on them instead, use "Change" on that leave.', 409);
  if (wfh) return fail('You already have a work from home request on some of those days.', 409);

  const data = await prisma.wfhRequest.create({ data: { userId: user.id, fromDate: from, toDate: to, days, reason: reason.trim() } });
  await tellAdmins('LEAVE_APPLIED', `Work from home request from ${user.name}`, `${user.name} asked to work from home ${fmtRange(range)} (${days} day${days === 1 ? '' : 's'}).`);
  return { data };
}

export async function cancelWfh(userId: string, id: string) {
  const row = await prisma.wfhRequest.findUnique({ where: { id } });
  if (!row || row.userId !== userId) return fail('Not found', 404);
  if (row.status === 'PENDING') { /* withdrawing a request nobody has decided yet */ }
  else if (row.status === 'APPROVED') {
    // An approved day that has not come yet can simply be given back. Days already gone stay as they were.
    if (dateKeyOf(row.fromDate) < todayKeyIST()) return fail('This work from home has already started. Ask an admin if it needs to change.');
  } else return fail('That request is already closed.');
  const data = await prisma.wfhRequest.update({ where: { id }, data: { status: 'CANCELLED' } });
  return { data };
}

export async function decideWfh(deciderId: string, id: string, decision: 'APPROVE' | 'REJECT', remarks?: string | null) {
  const row = await prisma.wfhRequest.findUnique({ where: { id }, include: { user: { select: { name: true } } } });
  if (!row) return fail('Not found', 404);
  const approve = decision === 'APPROVE';
  // whichever admin gets there first decides; a second click finds it already closed
  const claimed = await prisma.wfhRequest.updateMany({
    where: { id, status: 'PENDING' },
    data: { status: approve ? 'APPROVED' : 'REJECTED', decidedAt: new Date(), ...(approve ? { approvedBy: deciderId } : { rejectedBy: deciderId, remarks: remarks?.trim() || null }) },
  });
  if (claimed.count === 0) return fail('Someone already decided this request.', 409);
  const r = rangeOf(row);
  await createNotification(
    row.userId, approve ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
    approve ? 'Work from home approved' : 'Work from home not approved',
    approve ? `You can work from home ${fmtRange(r)}. Clock in as usual.` : `Your work from home request for ${fmtRange(r)} was not approved.${remarks?.trim() ? ` Reason: ${remarks.trim()}` : ''}`,
    '/attendance/leaves?tab=wfh',
  );
  return { data: { id, status: approve ? 'APPROVED' : 'REJECTED' } };
}

// ── Changing a leave that is already approved ─────────────────────────────────

export async function createLeaveChange(user: { id: string; name: string }, leaveId: string, kind: ChangeKind, range: KeyRange, reason: string) {
  const leave = await prisma.leave.findUnique({ where: { id: leaveId } });
  if (!leave || leave.userId !== user.id) return fail('Not found', 404);
  if (leave.status !== 'APPROVED') return fail('Only an approved leave can be changed this way. A pending one can be cancelled.');

  const bad = checkLeaveChange(kind, rangeOf(leave), range, todayKeyIST()) ?? reasonError(reason);
  if (bad) return fail(bad);
  const from = toDate(range.from), to = toDate(range.to);

  if (await prisma.leaveChange.findFirst({ where: { leaveId, status: 'PENDING' } })) return fail('This leave already has a change waiting for approval. Withdraw it first to ask for another.', 409);

  if (kind === 'TO_WFH') {
    if (workingDaysIn(range, await getHolidayKeySet(from, to)) === 0) return fail('Those days are Sundays or holidays, so there is nothing to switch.');
    const wfh = await prisma.wfhRequest.findFirst({ where: { userId: user.id, status: { in: ['PENDING', 'APPROVED'] }, fromDate: { lte: to }, toDate: { gte: from } } });
    if (wfh) return fail('You already have a work from home request on some of those days.', 409);
  }
  if (kind === 'CHANGE_DATES') {
    const clash = await prisma.leave.findFirst({ where: { userId: user.id, id: { not: leaveId }, status: { in: ['PENDING', 'APPROVED'] }, fromDate: { lte: to }, toDate: { gte: from } } });
    if (clash) return fail('You already have another leave on some of those dates.', 409);
  }

  const data = await prisma.leaveChange.create({ data: { leaveId, userId: user.id, kind, rangeFrom: from, rangeTo: to, reason: reason.trim() } });
  await tellAdmins('LEAVE_APPLIED', `Leave change request from ${user.name}`, `${user.name} asked to change an approved leave (${CHANGE_LABEL[kind].toLowerCase()}, ${fmtRange(range)}).`);
  return { data };
}

export async function withdrawLeaveChange(userId: string, id: string) {
  const row = await prisma.leaveChange.findUnique({ where: { id } });
  if (!row || row.userId !== userId) return fail('Not found', 404);
  if (row.status !== 'PENDING') return fail('That request is already closed.');
  const claimed = await prisma.leaveChange.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
  if (claimed.count === 0) return fail('That request is already closed.', 409);
  return { data: { id, status: 'CANCELLED' } };
}

/** The numbers kept on a leave row, worked out the same way a new request and its approval do. */
function leaveNumbers(r: KeyRange, holidays: ReadonlySet<string>) {
  const from = toDate(r.from), to = toDate(r.to);
  return { days: calculateWorkingDays(from, to, holidays), workingDaysCount: countWorkingDaysInRange(from, to, holidays) };
}

export async function decideLeaveChange(deciderId: string, id: string, decision: 'APPROVE' | 'REJECT', remarks?: string | null) {
  const change = await prisma.leaveChange.findUnique({ where: { id }, include: { leave: true, user: { select: { name: true } } } });
  if (!change) return fail('Not found', 404);
  if (change.status !== 'PENDING') return fail('Someone already decided this request.', 409);
  const approve = decision === 'APPROVE';
  const kind = change.kind as ChangeKind;
  const range: KeyRange = { from: dateKeyOf(change.rangeFrom), to: dateKeyOf(change.rangeTo) };
  const leaveRange = rangeOf(change.leave);

  if (!approve) {
    const claimed = await prisma.leaveChange.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED', decidedBy: deciderId, decidedAt: new Date(), remarks: remarks?.trim() || null } });
    if (claimed.count === 0) return fail('Someone already decided this request.', 409);
    await createNotification(change.userId, 'LEAVE_REJECTED', 'Leave change not approved',
      `Your request to change your leave (${fmtRange(range)}) was not approved, so your leave stays as it was.${remarks?.trim() ? ` Reason: ${remarks.trim()}` : ''}`, '/attendance/leaves');
    return { data: { id, status: 'REJECTED' } };
  }

  // the leave has to still be what the person asked to change
  if (change.leave.status !== 'APPROVED') return fail('That leave is no longer approved, so there is nothing to change.', 409);
  const bad = checkLeaveChange(kind, leaveRange, range, todayKeyIST());
  if (bad) return fail(`This can no longer be applied: ${bad} Reject it and ask the person to request again.`, 409);

  const span: KeyRange = { from: leaveRange.from < range.from ? leaveRange.from : range.from, to: leaveRange.to > range.to ? leaveRange.to : range.to };
  const holidays = await getHolidayKeySet(toDate(span.from), toDate(span.to));
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  const leave = change.leave;

  if (kind === 'CHANGE_DATES') {
    const clash = await prisma.leave.findFirst({
      where: { userId: leave.userId, id: { not: leave.id }, status: { in: ['PENDING', 'APPROVED'] }, fromDate: { lte: toDate(range.to) }, toDate: { gte: toDate(range.from) } },
    });
    if (clash) return fail('These dates now overlap another leave of theirs.', 409);
    ops.push(prisma.leave.update({ where: { id: leave.id }, data: { fromDate: toDate(range.from), toDate: toDate(range.to), ...leaveNumbers(range, holidays) } }));
  } else {
    // the leave days that stay: nothing, one piece, or two (before and after the released days)
    const parts = remainingParts(leaveRange, range).filter((p) => workingDaysIn(p, holidays) > 0);
    if (parts.length === 0) {
      ops.push(prisma.leave.update({ where: { id: leave.id }, data: { status: 'CANCELLED', remarks: 'Cancelled by an approved change request' } }));
    } else {
      ops.push(prisma.leave.update({ where: { id: leave.id }, data: { fromDate: toDate(parts[0].from), toDate: toDate(parts[0].to), ...leaveNumbers(parts[0], holidays) } }));
      if (parts[1]) {
        ops.push(prisma.leave.create({
          data: {
            userId: leave.userId, type: leave.type, reason: leave.reason, status: 'APPROVED', approvedBy: leave.approvedBy ?? deciderId,
            fromDate: toDate(parts[1].from), toDate: toDate(parts[1].to), ...leaveNumbers(parts[1], holidays),
          },
        }));
      }
    }
    const wfhDays = workingDaysIn(range, holidays);
    if (kind === 'TO_WFH' && wfhDays > 0) {
      ops.push(prisma.wfhRequest.create({
        data: {
          userId: leave.userId, fromDate: toDate(range.from), toDate: toDate(range.to), days: wfhDays, reason: change.reason,
          status: 'APPROVED', source: 'FROM_LEAVE', approvedBy: deciderId, decidedAt: new Date(),
        },
      }));
    }
  }
  // Closing the request is part of the same all-or-nothing step: if another admin got there first, none of it happens.
  ops.push(prisma.leaveChange.update({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', decidedBy: deciderId, decidedAt: new Date() } }));

  try { await prisma.$transaction(ops); }
  catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') return fail('Someone already decided this request.', 409);
    console.error('[leave change] could not apply', (e as Error).message);
    return fail('Could not apply the change. Nothing was changed. Please try again.', 500);
  }

  await createNotification(change.userId, 'LEAVE_APPROVED', 'Leave change approved',
    kind === 'TO_WFH' ? `You can work from home ${fmtRange(range)} instead of taking leave.`
      : kind === 'CANCEL_DAYS' ? `Your leave on ${fmtRange(range)} is cancelled. Those days are normal working days again.`
      : `Your leave now runs ${fmtRange(range)}.`, '/attendance/leaves');
  return { data: { id, status: 'APPROVED' } };
}
