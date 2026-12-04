import { describe, expect, it } from 'vitest';
import {
  brandKitSchema, contactNudge, countsFor, daysSince, isContact, isMonth, kitIsEmpty, mergeTimeline, monthRange, noteSchema,
  parseKeywords, progressFor, readKit, type TimelineEvent,
} from './clientRules';

const NOW = new Date('2026-11-20T10:00:00Z');
const ev = (id: string, at: string): TimelineEvent => ({ id, at, group: 'WORK', title: id });

describe('contact nudge', () => {
  it('says nothing for a recently spoken-to client', () => {
    expect(contactNudge('2026-11-10T00:00:00Z', true, NOW)).toBeNull();
  });
  it('nudges after 3 weeks and warns after 6', () => {
    expect(contactNudge('2026-10-25T00:00:00Z', true, NOW)?.level).toBe('WATCH');
    expect(contactNudge('2026-09-20T00:00:00Z', true, NOW)).toMatchObject({ level: 'AT_RISK', text: expect.stringMatching(/61 days/) });
  });
  it('asks for a first log when there is none, but never nags inactive clients', () => {
    expect(contactNudge(null, true, NOW)?.text).toMatch(/No call/);
    expect(contactNudge(null, false, NOW)).toBeNull();
  });
  it('counts whole days', () => {
    expect(daysSince('2026-11-19T10:00:00Z', NOW)).toBe(1);
    expect(daysSince(undefined, NOW)).toBeNull();
    expect(daysSince('nonsense', NOW)).toBeNull();
  });
});

describe('notes', () => {
  it('treats everything but a plain note as contact', () => {
    expect(isContact('CALL')).toBe(true);
    expect(isContact('WHATSAPP')).toBe(true);
    expect(isContact('NOTE')).toBe(false);
    expect(isContact('SPAM')).toBe(false);
  });
  it('wants a real line of text and a known kind', () => {
    expect(noteSchema.safeParse({ kind: 'CALL', body: 'Priya wants a Diwali push' }).success).toBe(true);
    expect(noteSchema.safeParse({ kind: 'CALL', body: ' ' }).success).toBe(false);
    expect(noteSchema.safeParse({ kind: 'TELEPATHY', body: 'hello there' }).success).toBe(false);
  });
});

describe('brand kit', () => {
  it('accepts a normal kit and rejects bad colours and links', () => {
    expect(brandKitSchema.safeParse({ colors: [{ name: 'Navy', hex: '#163563' }], fonts: { heading: 'Inter', body: 'Manrope' }, tone: 'Warm', links: [{ label: 'Guide', url: 'https://x.com/g' }] }).success).toBe(true);
    expect(brandKitSchema.safeParse({ colors: [{ name: 'Bad', hex: 'blue' }] }).success).toBe(false);
    expect(brandKitSchema.safeParse({ links: [{ label: 'x', url: 'javascript:alert(1)' }] }).success).toBe(false);
  });
  it('reads junk safely as an empty kit', () => {
    expect(kitIsEmpty(readKit(null))).toBe(true);
    expect(kitIsEmpty(readKit({ colors: 'oops' }))).toBe(true);
    expect(kitIsEmpty(readKit({ tone: 'Playful' }))).toBe(false);
  });
});

describe('timeline merge', () => {
  it('sorts newest first across sources and pages', () => {
    const r = mergeTimeline([[ev('a', '2026-11-01T00:00:00Z'), ev('c', '2026-11-03T00:00:00Z')], [ev('b', '2026-11-02T00:00:00Z')]], 2);
    expect(r.events.map((e) => e.id)).toEqual(['c', 'b']);
    expect(r.next).toBe('2026-11-02T00:00:00Z');
  });
  it('has no next page when everything fits', () => {
    expect(mergeTimeline([[ev('a', '2026-11-01T00:00:00Z')]], 5)).toEqual({ events: [ev('a', '2026-11-01T00:00:00Z')], next: null });
  });
});

describe('deliverables', () => {
  it('matches titles by keyword, or counts everything when there are none', () => {
    expect(countsFor('Instagram Reel for Diwali', ['reel'])).toBe(true);
    expect(countsFor('Website banner', ['reel', 'post'])).toBe(false);
    expect(countsFor('Anything at all', [])).toBe(true);
    expect(parseKeywords(' Reel, post ,reel, a ')).toEqual(['reel', 'post']);
  });
  it('reports done, on track and behind', () => {
    const line = { id: 'x', label: 'Posts', perMonth: 12, keywords: [] };
    expect(progressFor(line, 12, '2026-11', NOW).status).toBe('DONE');
    expect(progressFor(line, 1, '2026-11', NOW).status).toBe('BEHIND'); // 18/30 of the month gone
    expect(progressFor(line, 8, '2026-11', NOW).status).toBe('ON_TRACK');
    expect(progressFor(line, 5, '2026-10', NOW).status).toBe('BEHIND'); // a past month that fell short
    expect(progressFor(line, 0, '2026-12', NOW).status).toBe('ON_TRACK');
    expect(progressFor(line, 6, '2026-11', NOW).pct).toBe(50);
  });
  it('handles months', () => {
    expect(isMonth('2026-11')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);
    const r = monthRange('2026-12');
    expect(r.from.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(r.to.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});
