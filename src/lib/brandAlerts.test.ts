import { describe, expect, it } from 'vitest';
import { alertKey, withUpdates, sameAlertTitle } from './brandAlerts';
import { brandDecisions } from './decisions';

const sig = (title: string, tone: 'bad' | 'warn' = 'warn', area = 'sales', platform = 'Noon') => ({ area, platform, title, tone, brandName: 'B', detail: '' });
const now = new Date('2026-12-15T12:00:00Z');
const done = (title: string, at: string, tone = 'warn', status = 'HANDLED') => ({ key: alertKey(sig(title)), tone, status, note: 'x', byName: 'Asha', at });

describe('updates on brand alerts', () => {
  it('knows the same alert when only its numbers or dates change', () => {
    expect(alertKey(sig('Sales down 74% this month'))).toBe(alertKey(sig('Sales down 68% this month')));
    expect(alertKey(sig('Ad spend doubled on 14 Dec without the sales to match'))).toBe(alertKey(sig('Ad spend doubled on 2 Jan without the sales to match')));
    expect(alertKey(sig('1 product has under 20 days of stock'))).toBe(alertKey(sig('2 products have under 20 days of stock')));
    expect(alertKey(sig('1 selling product is out of stock'))).not.toBe(alertKey(sig('2 products have under 20 days of stock')));
    expect(alertKey(sig('Ads balance not entered', 'warn', 'wallet', 'Noon'))).not.toBe(alertKey(sig('Ads balance not entered', 'warn', 'wallet', 'Amazon.ae')));
  });
  it('quiets a handled alert for three days, then brings it back', () => {
    const s = [sig('Sales down 30% this month')];
    expect(withUpdates(s, [done('Sales down 25% this month', '2026-12-14T12:00:00Z')], now)[0].handled).toBe(true);
    expect(withUpdates(s, [done('Sales down 25% this month', '2026-12-12T11:00:00Z')], now)[0].handled).toBe(false);
  });
  it('brings it back at once when it turns red or is reopened', () => {
    expect(withUpdates([sig('Sales down 50% this month', 'bad')], [done('Sales down 30% this month', '2026-12-15T09:00:00Z')], now)[0].handled).toBe(false);
    const r = withUpdates([sig('Sales down 30% this month')], [done('Sales down 30% this month', '2026-12-15T10:00:00Z', 'warn', 'OPEN'), done('Sales down 30% this month', '2026-12-15T09:00:00Z')], now)[0];
    expect([r.handled, r.update]).toEqual([false, null]);
  });
  it('keeps an alert someone is working on, with the note', () => {
    expect(withUpdates([sig('Sales down 30% this month')], [done('Sales down 30% this month', '2026-12-15T09:00:00Z', 'warn', 'WORKING')], now)[0]).toMatchObject({ handled: false, update: { status: 'WORKING', byName: 'Asha' } });
  });
  it('takes a handled alert off the Dashboard too', () => {
    const b = (handled: boolean) => [{ slug: 'b', name: 'B', signals: [{ ...sig('Sales down 50% this month', 'bad'), handled }] }];
    expect(brandDecisions(b(false), false)).toHaveLength(1);
    expect(brandDecisions(b(true), false)).toHaveLength(0);
  });
});

describe('sameAlertTitle', () => {
  it('matches the same alert with other figures, not another platform or kind', () => {
    expect(sameAlertTitle('Fulva · Amazon.in: ACoS 41% against a 30% target', 'Fulva · Amazon.in: ACoS 47.5% against a 30% target')).toBe(true);
    expect(sameAlertTitle('Fulva · Flipkart: Ads balance low: about 1 day left', 'Fulva · Flipkart: Ads balance low: about 4 days left')).toBe(true);
    expect(sameAlertTitle('Fulva · Flipkart: ACoS 41% against a 30% target', 'Fulva · Amazon.in: ACoS 41% against a 30% target')).toBe(false);
    expect(sameAlertTitle('Fulva · Flipkart: ACoS 41% against a 30% target', 'Fulva · Flipkart: Daily run rate down 41%')).toBe(false);
  });
});
