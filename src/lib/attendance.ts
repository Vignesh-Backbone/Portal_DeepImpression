import { differenceInMinutes } from 'date-fns';

// ── IST helpers ───────────────────────────────────────────────────────────────
// All attendance dates are anchored to IST (UTC+5:30). Never use UTC date
// boundaries for Indian employees — a clock-in at 12:30 AM IST is still
// the same calendar day in India, but would be the previous UTC day.

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // 5h 30m in ms

/** Returns a Date representing noon UTC on the IST calendar date.
 *  Using noon UTC (rather than midnight) keeps this timestamp unambiguously
 *  on the correct IST calendar day regardless of the container timezone —
 *  every read/write path uses this same normalized value for a given day,
 *  so equality checks (e.g. the userId+date unique index) stay consistent. */
export function getISTMidnight(date: Date = new Date()): Date {
  const istMs   = date.getTime() + IST_OFFSET_MS;
  const istDate = new Date(istMs);
  const y = istDate.getUTCFullYear();
  const m = istDate.getUTCMonth();
  const d = istDate.getUTCDate();
  return new Date(Date.UTC(y, m, d, 12, 0, 0));
}

/** Reads a time typed by someone in India. "2026-10-16T09:30:00" has no timezone on it, and a server running in
 *  UTC would take it as 09:30 UTC (3:00 PM in India). A time with no zone is therefore read as IST; one that
 *  already carries a zone (Z or +05:30) is left exactly as given. */
export function parseIstTime(value: string): Date {
  return /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(value.trim()) ? new Date(value) : new Date(`${value.trim()}+05:30`);
}

/** Returns the IST calendar date string (yyyy-MM-dd) for a given UTC moment. */
export function getISTDateString(date: Date = new Date()): string {
  const istMs   = date.getTime() + IST_OFFSET_MS;
  const istDate = new Date(istMs);
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns a plain Date object set to the IST calendar date (time zeroed in local TZ).
 *  Use this when you need a Date for date-fns formatting of a DB timestamp. */
export function getISTDate(date: Date = new Date()): Date {
  const istMs   = date.getTime() + IST_OFFSET_MS;
  const istDate = new Date(istMs);
  return new Date(istDate.getUTCFullYear(), istDate.getUTCMonth(), istDate.getUTCDate());
}

// ── Constants ─────────────────────────────────────────────────────────────────

/** Minimum session duration in minutes. Sessions shorter than this are rejected. */
export const MIN_SESSION_MINUTES = 5;

/** Minutes required to count as a full present day (8 hours). */
export const PRESENT_THRESHOLD_MINUTES = 480;

export interface AttendanceSession {
  id:           string;
  attendanceId: string;
  clockIn:      string | Date;
  clockOut:     string | Date | null;
  durationMins: number | null;
  note:         string | null;
  createdAt:    string | Date;
}

/** Sum only completed (clocked-out) sessions. Does NOT include any open session.
 *  Use this in API routes — the client tick timer handles the live portion. */
export function calculateCompletedMinutes(sessions: AttendanceSession[]): number {
  return sessions.reduce((total, session) => {
    if (!session.clockOut) return total;
    return total + (session.durationMins ?? 0);
  }, 0);
}

/** Sum all completed sessions + current open session (counted to now).
 *  Only use this client-side or when a point-in-time snapshot is needed. */
export function calculateTotalWorkedMinutes(sessions: AttendanceSession[]): number {
  return sessions.reduce((total, session) => {
    if (!session.clockOut) {
      const diff = differenceInMinutes(new Date(), new Date(session.clockIn));
      return total + Math.max(0, diff);
    }
    return total + (session.durationMins ?? 0);
  }, 0);
}

/** Format minutes to "Xh Ym" display string. */
export function formatWorkedTime(totalMinutes: number): string {
  const mins  = Math.max(0, totalMinutes);
  const hours = Math.floor(mins / 60);
  const rem   = mins % 60;
  if (hours === 0) return `${rem}m`;
  if (rem   === 0) return `${hours}h`;
  return `${hours}h ${rem}m`;
}

/** Check if employee is currently clocked in (has an open session). */
export function isCurrentlyActive(sessions: AttendanceSession[]): boolean {
  return sessions.some((s) => s.clockOut === null);
}

/** Get the active (open) session, or null. */
export function getActiveSession(sessions: AttendanceSession[]): AttendanceSession | null {
  return sessions.find((s) => s.clockOut === null) ?? null;
}

/** Get the earliest clockIn of the day. */
export function getFirstClockIn(sessions: AttendanceSession[]): Date | null {
  if (sessions.length === 0) return null;
  const sorted = [...sessions].sort(
    (a, b) => new Date(a.clockIn).getTime() - new Date(b.clockIn).getTime(),
  );
  return new Date(sorted[0].clockIn);
}

/** Get the latest clockOut of the day (null if any session is still open). */
export function getLastClockOut(sessions: AttendanceSession[]): Date | null {
  if (sessions.some((s) => !s.clockOut)) return null;
  if (sessions.length === 0) return null;
  const sorted = [...sessions].sort(
    (a, b) => new Date(b.clockOut!).getTime() - new Date(a.clockOut!).getTime(),
  );
  return new Date(sorted[0].clockOut!);
}

/** Calculate break duration in minutes between two consecutive sessions. */
export function getBreakMinutes(prev: AttendanceSession, next: AttendanceSession): number {
  if (!prev.clockOut) return 0;
  return Math.max(0, differenceInMinutes(new Date(next.clockIn), new Date(prev.clockOut)));
}

/** Determine day status for calendar based on sessions. */
export function getDayWorkedStatus(
  sessions: AttendanceSession[],
  isWeekend: boolean,
  isFuture: boolean,
): 'present' | 'partial' | 'absent' | 'weekend' | 'future' {
  if (isWeekend) return 'weekend';
  if (isFuture)  return 'future';
  if (sessions.length === 0) return 'absent';
  const total = calculateTotalWorkedMinutes(sessions);
  return total >= PRESENT_THRESHOLD_MINUTES ? 'present' : 'partial'; // 8h threshold
}
