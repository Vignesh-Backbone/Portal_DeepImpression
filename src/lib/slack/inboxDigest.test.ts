import { describe, expect, it } from 'vitest';
import { buildInboxNotice, inboxSource, inboxWindow, isInboxTask, type InboxTask } from './inboxDigest';

const iso = (d: Date) => d.toISOString();
const task = (id: string, extra: Partial<InboxTask> = {}): InboxTask => ({
  humanId: id, title: `Task ${id}`, description: 'WhatsApp JMT Store DM: quote (27 Oct)', dueDate: null, client: { name: 'J.M.T Store' }, ...extra,
});

describe('inbox digest windows (India time)', () => {
  it('09:30 IST (04:00 UTC) covers yesterday 17:30 up to 09:30', () => {
    const w = inboxWindow(new Date('2026-10-29T04:00:00Z'));
    expect(w.slot).toBe('am');
    expect(w.day).toBe('2026-10-29');
    expect(iso(w.start)).toBe('2026-10-28T12:00:00.000Z'); // 17:30 IST on the 28th
    expect(iso(w.end)).toBe('2026-10-29T04:00:00.000Z');   // 09:30 IST on the 29th
  });

  it('17:30 IST (12:00 UTC) covers 09:30 up to 17:30 the same day', () => {
    const w = inboxWindow(new Date('2026-10-29T12:00:00Z'));
    expect(w.slot).toBe('pm');
    expect(iso(w.start)).toBe('2026-10-29T04:00:00.000Z');
    expect(iso(w.end)).toBe('2026-10-29T12:00:00.000Z');
  });

  it('a late cron run still covers the same span, so nothing is lost or repeated', () => {
    expect(inboxWindow(new Date('2026-10-29T04:20:00Z'))).toEqual(inboxWindow(new Date('2026-10-29T04:00:00Z')));
    expect(inboxWindow(new Date('2026-10-29T12:40:00Z'))).toEqual(inboxWindow(new Date('2026-10-29T12:00:00Z')));
  });

  it('consecutive digests tile the day with no gap and no overlap', () => {
    const am = inboxWindow(new Date('2026-10-29T04:00:00Z'));
    const pm = inboxWindow(new Date('2026-10-29T12:00:00Z'));
    const nextAm = inboxWindow(new Date('2026-10-30T04:00:00Z'));
    expect(iso(am.end)).toBe(iso(pm.start));
    expect(iso(pm.end)).toBe(iso(nextAm.start));
  });

  it('a run after midnight IST belongs to the previous evening digest', () => {
    const w = inboxWindow(new Date('2026-10-29T20:00:00Z')); // 01:30 IST on the 30th
    expect(w.slot).toBe('pm');
    expect(w.day).toBe('2026-10-29');
  });
});

describe('which tasks count', () => {
  it('recognises harvested tasks by where their description starts', () => {
    expect(isInboxTask('From Fathom: iOS Meeting (27 Oct) - https://fathom.video/calls/1')).toBe(true);
    expect(isInboxTask('WhatsApp JMT Store DM: "..." (27 Oct)')).toBe(true);
    expect(isInboxTask('Fix the homepage banner')).toBe(false);
    expect(isInboxTask(null)).toBe(false);
  });
  it('labels the source', () => {
    expect(inboxSource('From Fathom: x')).toBe('Fathom');
    expect(inboxSource('WhatsApp y')).toBe('WhatsApp');
  });
});

describe('the digest notification', () => {
  it('lists every task with id, client and source', () => {
    const m = buildInboxNotice([task('TASK-093'), task('TASK-094', { description: 'From Fathom: x', client: { name: 'Energyman' } })], 'am');
    expect(m.title).toBe('Morning Task Inbox: 2 new tasks from your meetings and WhatsApp');
    expect(m.body).toContain('TASK-093');
    expect(m.body).toContain('TASK-094');
    expect(m.body).toContain('Energyman');
    expect(m.body).toContain('Fathom');
  });
  it('says "Evening" for the 17:30 digest and uses the singular for one task', () => {
    const m = buildInboxNotice([task('TASK-1')], 'pm');
    expect(m.title).toBe('Evening Task Inbox: 1 new task from your meetings and WhatsApp');
  });
  it('shortens a very long list', () => {
    const many = Array.from({ length: 40 }, (_, i) => task(`TASK-${i + 1}`));
    const m = buildInboxNotice(many, 'am');
    expect(m.body).toContain('+15 more');
    expect(m.body).not.toContain('TASK-40 ');
  });
  it('shows the due date in India time', () => {
    const m = buildInboxNotice([task('T-1', { dueDate: new Date('2026-12-23T00:00:00Z') })], 'am');
    expect(m.body).toContain('due 23 Dec');
  });
});
