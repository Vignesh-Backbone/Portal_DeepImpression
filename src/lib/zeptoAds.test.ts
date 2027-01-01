import { describe, expect, it } from 'vitest';
import { rawFile } from './flipkartRaw';
import { blinkitTabs, zeptoAdsSheets } from './blinkitRaw';

describe('Zepto ads report', () => {
  it('reads a file name that covers several whole months', () => {
    expect(rawFile('Hammer_Zepto_', 'Hammer_Zepto_Ads_BrandMetrics_Oct-Dec-2026.xlsx')).toEqual({ kind: 'ads', from: '2026-10-01', to: '2026-12-31' });
    expect(rawFile('Hammer_Zepto_', 'Hammer_Zepto_Ads_Dec-Jan-2027.xlsx')).toEqual({ kind: 'ads', from: '2026-12-01', to: '2027-01-31' });
    expect(rawFile('Hammer_Zepto_', 'Hammer_Zepto_Ads_Foo-Dec-2026.xlsx')).toBeNull();
  });

  const metrics = { name: 'Sheet1', rows: [['Date', 'BrandID', 'BrandName', 'Spends'], ['2026-10-01', 'x', 'Hammer', '52074'], ['2026-10-02', 'x', 'Hammer', 48870], ['2026-10-03', 'x', 'Hammer', 0], [null, null, null, null]] };
  const wallet = { name: 'Sheet1', rows: [['TransactionID', 'Type', 'Subtype', 'CreatedAt', 'Amount'], ['t1', 'debit', 'postpaid_incentive_ad_spends', '2026-12-28T00:01:00+05:30', '164002']] };

  it('takes the daily spend and leaves the wallet statement out', () => {
    expect(zeptoAdsSheets([metrics])).toEqual([{ name: 'ads', rows: [['Date', 'Campaign Name', 'Spend'], ['2026-10-01', 'All campaigns', 52074], ['2026-10-02', 'All campaigns', 48870]] }]);
    expect(zeptoAdsSheets([wallet])).toEqual([]);
  });

  it('shows on the dashboard as Zepto ad spend per day', () => {
    const t = blinkitTabs({ sales: [], inventory: null, ads: [{ file: { kind: 'ads', from: '2026-10-01', to: '2026-12-31' }, sheets: zeptoAdsSheets([metrics, wallet]) }] }, 'Zepto');
    expect(t.daily.DB_AdsDaily.slice(1)).toEqual([['2026-10-01', 'Zepto ads', 0, 0, 52074, 0, 0], ['2026-10-02', 'Zepto ads', 0, 0, 48870, 0, 0]]);
    expect(t.daily.KAM_Upload.slice(1)).toEqual([['2026-10-01', 'Zepto', 'Ads · All campaigns', 'Zepto ads: All campaigns', 0, 0, 0, 52074, 0, null], ['2026-10-02', 'Zepto', 'Ads · All campaigns', 'Zepto ads: All campaigns', 0, 0, 0, 48870, 0, null]]);
  });
});
