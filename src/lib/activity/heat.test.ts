import { describe, expect, it } from 'vitest';
import { addEvents, addFeedCounts, addSpans, emptyHours, hourIn, hourWindow, isQuiet, level, matchByName, mayOpenActivity, minutesPerHour, score, sortPeople, totals, type PersonActivity } from './heat';

const DAY = Date.parse('2026-12-08T00:00:00+05:30');
const at = (hhmm: string) => Date.parse(`2026-12-08T${hhmm}:00+05:30`);
const person = (name: string, fill: (h: ReturnType<typeof emptyHours>) => void = () => {}): PersonActivity => {
  const hours = emptyHours(); fill(hours);
  return { userId: name, name, designation: null, avatarUrl: null, calendarLinked: false, whatsappMapped: false, hours };
};

describe('activity heat map', () => {
  it('opens only for people on the list, admin or not', () => {
    expect(mayOpenActivity(['activity'])).toBe(true);
    expect(mayOpenActivity(['sales'])).toBe(false);
    expect(mayOpenActivity(undefined)).toBe(false);
  });

  it('places instants and spans in India hours', () => {
    expect(hourIn(DAY, at('09:59'))).toBe(9);
    expect(hourIn(DAY, DAY - 1)).toBeNull();
    const m = minutesPerHour(DAY, at('09:40'), at('11:15'));
    expect([m[9], m[10], m[11], m[12]]).toEqual([20, 60, 15, 0]);
    // A session left open overnight is cut at midnight
    expect(minutesPerHour(DAY, at('23:30'), at('23:30') + 5 * 3_600_000)[23]).toBe(30);
  });

  it('adds up the signals and caps minutes at an hour', () => {
    const h = emptyHours();
    addSpans(h, 'clockedMins', DAY, [{ start: at('10:00'), end: at('12:00') }, { start: at('10:30'), end: at('11:00') }]);
    addSpans(h, 'meetingMins', DAY, [{ start: at('10:00'), end: at('10:45') }]);
    addEvents(h, 'portal', DAY, [at('10:05'), at('10:50'), at('13:00')]);
    addFeedCounts(h, 'whatsapp', '2026-12-08', { '2026-12-08 10': 4, '2026-12-07 10': 9, 'junk': 1 });
    addFeedCounts(h, 'mail', '2026-12-08', undefined);
    expect(h[10]).toEqual({ hour: 10, clockedMins: 60, portal: 2, meetingMins: 45, whatsapp: 4, mail: 0 });
    expect(score(h[10])).toBe(9);
    expect(level(h[10])).toBe(3);
    expect(level(h[9])).toBe(0);
  });

  it('calls a clocked-in hour with no signal quiet, but not the hour still running', () => {
    const p = person('A', (h) => { for (const x of [10, 11, 12, 13]) h[x].clockedMins = 60; h[10].portal = 1; h[14].clockedMins = 20; });
    expect(isQuiet(p.hours[11])).toBe(true);
    expect(isQuiet(p.hours[10])).toBe(false);
    expect(isQuiet(p.hours[14])).toBe(false); // under half the hour
    expect(totals(p)).toMatchObject({ clockedMins: 260, activeHours: 1, quietHours: 3, longestQuiet: 3 });
    expect(totals(p, 13)).toMatchObject({ quietHours: 2, longestQuiet: 2 });
  });

  it('draws 9 to 19 and stretches for early or late work', () => {
    expect(hourWindow([person('A')])).toEqual({ from: 9, to: 19 });
    expect(hourWindow([person('A', (h) => { h[7].clockedMins = 10; h[21].mail = 1; })])).toEqual({ from: 7, to: 21 });
  });

  it('lists the quietest people first and absent people last', () => {
    const quiet = person('Quiet', (h) => { h[10].clockedMins = 60; h[11].clockedMins = 60; });
    const busy = person('Busy', (h) => { h[10].clockedMins = 60; h[10].portal = 3; });
    const away = person('Away');
    expect(sortPeople([away, busy, quiet]).map((p) => p.name)).toEqual(['Quiet', 'Busy', 'Away']);
  });

  it('matches a WhatsApp name only when one person fits', () => {
    const team = [{ name: 'Veeresh K' }, { name: 'Arun Kumar' }, { name: 'Arun Das' }];
    expect(matchByName('Veeresh Veeru', team)?.name).toBe('Veeresh K');
    expect(matchByName('Arun', team)).toBeNull();
    expect(matchByName('arun  das', team)?.name).toBe('Arun Das');
    expect(matchByName('', team)).toBeNull();
  });
});
