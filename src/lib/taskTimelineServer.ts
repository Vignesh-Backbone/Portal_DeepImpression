/** The due date for a task nobody gave one, with the company holidays read from Desk. Rules: taskTimeline.ts. */
import { getHolidayKeySet } from '@/lib/holidaysDb';
import { dueBy, timelineOf } from '@/lib/taskTimeline';

export const holidaysAhead = (from: Date) => getHolidayKeySet(from, new Date(+from + 60 * 86_400_000));
export const dueFor = async (title: string, now: Date = new Date()): Promise<Date> => dueBy(timelineOf(title), now, await holidaysAhead(now));
