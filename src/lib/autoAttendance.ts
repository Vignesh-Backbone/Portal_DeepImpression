import type { PrismaClient } from '@prisma/client';
import { differenceInMinutes } from 'date-fns';

/**
 * Working hours from laptop activity. An open Desk on a laptop says "still here" about once a minute.
 * - Signals stop (the laptop slept, or Desk was closed) for more than GAP_MINS: the session ends at the last signal.
 * - Signals come back: a new session opens.
 * - The computer reports nobody at it for IDLE_MINS, or its screen locked (Chrome and Edge, once allowed): the session
 *   ends when that began, and a new one opens when someone is back.
 * A manual Clock out stops this for the rest of the day, until a manual Clock in.
 */
export const GAP_MINS = 10;
export const IDLE_MINS = 30;
/** Automatic sessions split a day into many pieces, so the day's cap is far above the 10 of manual punches. */
export const MAX_SESSIONS_PER_DAY = 60;

const MS = 60_000;

export interface OpenSession { clockIn: Date; lastSeenAt: Date | null }

export interface Step {
  /** End the open session at this time. */
  close?: Date;
  /** Open a new session now. */
  start: boolean;
  /** Mark the open session as seen now. */
  touch: boolean;
}

/**
 * What one signal does. `awaySince` is set when the computer says nobody is at it (or its screen is locked) and
 * since when; `paused` when the person clocked out by hand today; `full` when the day has no room for a new session.
 */
export function step(open: OpenSession | null, now: Date, opts: { awaySince?: Date | null; paused?: boolean; full?: boolean } = {}): Step {
  const away = opts.awaySince ?? null;
  const mayStart = !away && !opts.paused && !opts.full;
  if (!open) return { start: mayStart, touch: false };

  const clamp = (d: Date) => (d < open.clockIn ? open.clockIn : d > now ? now : d);
  // A gap in the signals: the laptop slept or Desk was closed. The session ended at the last signal.
  if (open.lastSeenAt && now.getTime() - open.lastSeenAt.getTime() > GAP_MINS * MS) {
    return { close: clamp(open.lastSeenAt), start: mayStart, touch: false };
  }
  if (away) return { close: clamp(away), start: false, touch: false };
  return { start: false, touch: true };
}

/** `awaySince` as the browser sent it: only a time in the last day, and never in the future. */
export function readAwaySince(value: unknown, now: Date): Date | null {
  if (typeof value !== 'string') return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  if (d > now) return now;
  return now.getTime() - d.getTime() > 24 * 60 * MS ? null : d;
}

const isOpen = { OR: [{ clockOut: null }, { clockOut: { isSet: false } }] };

/**
 * Ends every session whose laptop stopped sending signals more than GAP_MINS ago, at its last signal, so the
 * attendance pages and the Team Timeline never show a sleeping laptop as still working. Pass a user id to do
 * only that person's. Returns how many were ended.
 */
export async function closeStaleSessions(prisma: PrismaClient, userId?: string, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - GAP_MINS * MS);
  const stale = await prisma.attendanceSession.findMany({
    where: { ...isOpen, lastSeenAt: { lt: cutoff }, ...(userId ? { attendance: { userId } } : {}) },
    select: { id: true, clockIn: true, lastSeenAt: true },
  });
  for (const s of stale) {
    const end = s.lastSeenAt && s.lastSeenAt > s.clockIn ? s.lastSeenAt : s.clockIn;
    await prisma.attendanceSession.update({
      where: { id: s.id },
      data: { clockOut: end, durationMins: Math.max(0, differenceInMinutes(end, s.clockIn)), note: 'Ended when the laptop went to sleep or Desk was closed' },
    });
  }
  return stale.length;
}
