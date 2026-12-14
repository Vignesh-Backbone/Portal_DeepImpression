import { describe, it, expect, vi } from 'vitest';
import { prepareRows, keepRow, rollUpWeekly, weekStart, windows, duplicateReportId, isColumnError, todayIn, addDays, type AdsRow } from './rows';
import { SPECS, SPEC_BY_KEY, requestBody } from './specs';
import { dailyJobs, backfillJobs, manualJobs, rollUpLine, dataDayOf } from './reportJobs';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

const spec = (k: string) => SPEC_BY_KEY.get(k)!;

describe('report specs', () => {
  it('keeps the 13 tested specs', () => {
    expect(SPECS).toHaveLength(13);
    expect(new Set(SPECS.map((s) => s.key)).size).toBe(13);
  });

  it('adds id columns, and drops them on the fallback', () => {
    const full = requestBody(spec('sp_searchterms'), '2026-12-13', '2026-12-13');
    expect(full.configuration.columns).toEqual(expect.arrayContaining(['searchTerm', 'campaignId', 'adGroupId', 'keywordId']));
    expect(full.configuration).toMatchObject({ reportTypeId: 'spSearchTerm', timeUnit: 'DAILY', format: 'GZIP_JSON', groupBy: ['searchTerm'] });
    const basic = requestBody(spec('sp_searchterms'), '2026-12-13', '2026-12-13', true);
    expect(basic.configuration.columns).not.toContain('keywordId');
    expect(basic.configuration.columns).toEqual(spec('sp_searchterms').columns);
  });
});

describe('rows', () => {
  it('maps SP 14-day metrics and SB/SD plain metrics onto the same names', () => {
    const [sp] = prepareRows([{ date: '2026-12-13', campaignName: 'C', campaignId: 11, impressions: '100', clicks: 3, cost: 4.567891, purchases14d: 1, sales14d: 999, unitsSoldClicks14d: 2 }], spec('sp_campaigns'));
    expect(sp).toMatchObject({ adType: 'SP', level: 'CAMPAIGN', campaignId: '11', impressions: 100, clicks: 3, cost: 4.5679, sales: 999, orders: 1, units: 2 });
    const [sb] = prepareRows([{ date: '2026-12-13', campaignName: 'B', impressions: 5, clicks: 1, cost: 2, purchases: 1, sales: 50, unitsSold: 1, keywordText: 'shoes', matchType: 'EXACT', keywordId: 7 }], spec('sb_targeting'));
    expect(sb).toMatchObject({ adType: 'SB', level: 'TARGET', keywordText: 'shoes', matchType: 'EXACT', targetId: '7', sales: 50, orders: 1 });
  });

  it('keeps search terms only with a click, spend or order', () => {
    const rows = prepareRows([
      { date: '2026-12-13', searchTerm: 'seen only', impressions: 40, clicks: 0, cost: 0 },
      { date: '2026-12-13', searchTerm: 'clicked', impressions: 40, clicks: 1, cost: 0.5 },
      { date: '2026-12-13', searchTerm: 'late order', impressions: 0, clicks: 0, cost: 0, purchases14d: 1 },
      { date: 'bad', searchTerm: 'x', clicks: 9 },
    ], spec('sp_searchterms'));
    expect(rows.map((r) => r.searchTerm)).toEqual(['clicked', 'late order']);
  });

  it('keeps other levels when anything happened', () => {
    const base = { level: 'TARGET', impressions: 0, clicks: 0, cost: 0, orders: 0 } as AdsRow;
    expect(keepRow(base)).toBe(false);
    expect(keepRow({ ...base, impressions: 1 })).toBe(true);
  });
});

describe('weekly roll-up', () => {
  it('finds the Monday', () => {
    expect(weekStart('2026-12-14')).toBe('2026-12-14'); // Monday
    expect(weekStart('2026-12-20')).toBe('2026-12-14'); // Sunday
    expect(weekStart('2026-12-13')).toBe('2026-12-07');
  });

  it('adds a search term up across the week and keeps different terms apart', () => {
    const row = (date: string, searchTerm: string, clicks: number, cost: number): AdsRow => ({
      date, adType: 'SP', level: 'SEARCH_TERM', campaignId: '1', campaignName: 'C', adGroupId: '2', adGroupName: 'G', targetId: '3',
      keywordText: 'kw', matchType: 'BROAD', targeting: null, searchTerm, placement: null, impressions: 10, clicks, cost, sales: 0, orders: 0, units: 0,
    });
    const out = rollUpWeekly([row('2026-12-14', 'a', 1, 0.1), row('2026-12-16', 'a', 2, 0.2), row('2026-12-16', 'b', 1, 1), row('2026-12-21', 'a', 1, 1)]);
    expect(out).toHaveLength(3);
    const a = out.find((r) => r.searchTerm === 'a' && r.date === '2026-12-14')!;
    expect(a).toMatchObject({ clicks: 3, cost: 0.3, impressions: 20 });
  });

  it('rolls up only whole weeks older than 60 days', () => {
    expect(rollUpLine('2026-12-14')).toBe(weekStart(addDays('2026-12-14', -60)));
  });
});

describe('dates and jobs', () => {
  it('splits a range into windows of at most 31 days, newest first', () => {
    const w = windows('2026-09-16', '2026-12-14', 31);
    expect(w[0]).toEqual({ startDate: '2026-11-14', endDate: '2026-12-14' });
    expect(w.at(-1)!.startDate).toBe('2026-09-16');
    expect(w.reduce((n, x) => n + (Date.parse(x.endDate) - Date.parse(x.startDate)) / 86_400_000 + 1, 0)).toBe(90);
  });

  it('uses the account time zone for the data day', () => {
    const now = new Date('2026-12-14T02:30:00Z'); // 08:00 IST
    expect(todayIn('Asia/Kolkata', now)).toBe('2026-12-14');
    expect(dataDayOf({ timezone: 'Asia/Kolkata' }, now)).toBe('2026-12-13');
    expect(dataDayOf({ timezone: 'America/Los_Angeles' }, now)).toBe('2026-12-12'); // still the 13th there
    expect(todayIn('Not/AZone', now)).toBe('2026-12-14');
  });

  it('asks for yesterday every morning, and 14 days of campaigns', () => {
    const jobs = dailyJobs('2026-12-13');
    expect(jobs).toHaveLength(13);
    expect(jobs.find((j) => j.specKey === 'sp_campaigns')).toEqual({ specKey: 'sp_campaigns', startDate: '2026-11-30', endDate: '2026-12-13' });
    expect(jobs.find((j) => j.specKey === 'sp_searchterms')).toEqual({ specKey: 'sp_searchterms', startDate: '2026-12-13', endDate: '2026-12-13' });
  });

  it('backfills 90 days of SP and 60 of SB/SD on first connect', () => {
    const jobs = backfillJobs('2026-12-13');
    const days = (k: string) => jobs.filter((j) => j.specKey === k).reduce((n, x) => n + (Date.parse(x.endDate) - Date.parse(x.startDate)) / 86_400_000 + 1, 0);
    expect(days('sp_searchterms')).toBe(90);
    expect(days('sb_campaigns')).toBe(60);
    expect(days('sd_targeting')).toBe(60);
    expect(jobs.every((j) => j.endDate === '2026-12-13' || j.endDate < '2026-12-13')).toBe(true);
  });

  it('caps a manual pull at what Amazon keeps', () => {
    expect(manualJobs('2026-12-13', 7).filter((j) => j.specKey === 'sd_campaigns')).toEqual([{ specKey: 'sd_campaigns', startDate: '2026-12-07', endDate: '2026-12-13' }]);
    const sb = manualJobs('2026-12-13', 90).filter((j) => j.specKey === 'sb_campaigns');
    expect(sb.at(-1)!.startDate).toBe(addDays('2026-12-13', -59));
  });

  it('reads the duplicate report id from a 425, and spots column errors', () => {
    expect(duplicateReportId({ detail: 'The Request is a duplicate of : 0b3a2f43-1c2d-4e5f-8a9b-1234567890ab' })).toBe('0b3a2f43-1c2d-4e5f-8a9b-1234567890ab');
    expect(duplicateReportId({ detail: 'nothing here' })).toBeNull();
    expect(isColumnError('configuration.columns contains an invalid value: keywordId')).toBe(true);
    expect(isColumnError('Unauthorized')).toBe(false);
  });
});
