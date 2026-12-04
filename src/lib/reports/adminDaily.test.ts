import { describe, expect, it } from 'vitest';
import { attendanceText, type PersonRow } from './adminDaily';

const row = (o: Partial<PersonRow>): PersonRow => ({ name: 'A', designation: null, state: 'missing', firstIn: null, lastOut: null, workedMins: 0, notice: null, finishedToday: [], dueToday: [], overdue: 0, inProgress: 0, open: 0, ...o });

describe('attendanceText', () => {
  it('says who is in and for how long', () => {
    expect(attendanceText(row({ state: 'in', firstIn: '9:42 am', workedMins: 75 }), 'morning')).toBe('In since 9:42 am · 1h 15m');
    expect(attendanceText(row({ state: 'out', firstIn: '9:42 am', lastOut: '6:30 pm', workedMins: 500 }), 'evening')).toBe('9:42 am–6:30 pm · 8h 20m');
  });
  it('says who is missing, on leave or works anywhere', () => {
    expect(attendanceText(row({}), 'morning')).toBe('Not clocked in yet');
    expect(attendanceText(row({}), 'evening')).toBe('Did not clock in');
    expect(attendanceText(row({ state: 'leave' }), 'morning')).toBe('On leave');
    expect(attendanceText(row({ state: 'anywhere' }), 'morning')).toBe('Works from anywhere');
  });
});
