import { describe, expect, it } from 'vitest';
import { caseDue, dueBy, replyDate, timelineOf } from './taskTimeline';

const day = (d: Date | null) => d && new Date(+d + 5.5 * 3600e3).toISOString().slice(0, 16);
const wed = new Date('2026-12-16T05:00:00Z'); // Wednesday 10:30 am India time

describe('which timeline a task gets', () => {
  it('inventory and ads are for the same day', () => {
    for (const t of ['BSY India: Send stock to FBA', 'BSY India: Clear slow stock', 'Share stock and sales report and AMS spend report', 'Lenyes · Amazon.in: ACoS 147% against a 30% target', 'Arabgraph · Amazon.ae: Ad spend with no ad sales', 'Prepone Amazon India shipment delivery to 19th or 21st Dec', 'Confirm receipt of PV102 inventory transfer']) expect(timelineOf(t), t).toBe('SAME_DAY');
  });
  it('cases, claims and everything else get a day', () => {
    for (const t of ['Share FBA removal reimbursement claim tracker', 'Raise Amazon case for Easy Ship pickup delays', 'Share Fulva A+ content', 'Find a super stockist', 'Pick stock images for the store', 'Arabgraph · Noon: Daily run rate down 100%', 'Add the address']) expect(timelineOf(t), t).toBe('ONE_DAY');
  });
});

describe('due dates', () => {
  it('same day until 6 pm, then the next working day', () => {
    expect(day(dueBy('SAME_DAY', wed))).toBe('2026-12-16T18:00');
    expect(day(dueBy('SAME_DAY', new Date('2026-12-16T12:29:00Z')))).toBe('2026-12-16T18:00');
    expect(day(dueBy('SAME_DAY', new Date('2026-12-16T12:30:00Z')))).toBe('2026-12-17T18:00');
  });
  it('one day, skipping Sundays and holidays', () => {
    expect(day(dueBy('ONE_DAY', wed))).toBe('2026-12-17T18:00');
    expect(day(dueBy('ONE_DAY', new Date('2026-12-19T05:00:00Z')))).toBe('2026-12-21T18:00');            // Saturday
    expect(day(dueBy('ONE_DAY', new Date('2026-12-24T05:00:00Z'), new Set(['2026-12-25'])))).toBe('2026-12-26T18:00');
    expect(day(dueBy('SAME_DAY', new Date('2026-12-20T05:00:00Z')))).toBe('2026-12-21T18:00');           // Sunday
    expect(day(dueBy('ONE_DAY', new Date('2026-12-16T19:00:00Z')))).toBe('2026-12-18T18:00');            // already Thursday in India
  });
});

describe('what a case reply says', () => {
  const on = (t: string) => day(replyDate(t, wed))?.slice(0, 10) ?? null;
  it('reads the time it gives', () => {
    expect(on('approved the Claim AED 901.00 and payment will be released within 6 business days against this PQV ID')).toBe('2026-12-23');
    expect(on('We will get back to you within 24-48 hours.')).toBe('2026-12-18');
    expect(on('Please allow us 3 to 5 days to check')).toBe('2026-12-21');
    expect(on('this takes up to two weeks')).toBe('2026-12-30');
    expect(on('Reply within 12 hours')).toBe('2026-12-17');
    expect(on('will be fixed by 20th December')).toBe('2026-12-20'); expect(on('before Jan 4')).toBe('2027-01-04'); expect(on('by tomorrow')).toBe('2026-12-17');
  });
  it('does not take other numbers and past dates for a deadline', () => {
    for (const t of ['Customer Reports dated 11 December to 13 December', 'Thank you for creating a new Case: 13599993342', 'sold 40 units in 30 days of sales', 'raised by 2 December', 'by 45 December', 'under investigation', 'refund within 180 days']) expect(on(t), t).toBeNull();
  });
  it('a case with no date in it is due the next working day', () => {
    expect(day(caseDue('under investigation', wed))).toBe('2026-12-17T18:00');
    expect(day(caseDue('payment within 6 business days', wed, new Set(['2026-12-22'])))).toBe('2026-12-24T18:00');
  });
});
