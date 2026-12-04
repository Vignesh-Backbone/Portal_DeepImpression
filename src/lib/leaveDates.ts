/**
 * A leave's dates are stored as the calendar day typed in the form (midnight UTC of that day). Comparing them as
 * instants against local midnights drops the first day for anyone east of UTC (a leave from 5 Oct 00:00 UTC is
 * 5:30 AM on 5 Oct in India, which is after 5 Oct 00:00 local). Compare by calendar day instead.
 */
export const dayKeyOf = (iso: string): string => iso.slice(0, 10);

/** Does the leave (stored from/to) cover the calendar day yyyy-MM-dd? */
export function leaveCoversDay(fromIso: string, toIso: string, day: string): boolean {
  return day >= dayKeyOf(fromIso) && day <= dayKeyOf(toIso);
}
