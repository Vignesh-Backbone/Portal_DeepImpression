import { describe, it, expect } from 'vitest';
import { change, csv, eachDay, isCustomerOrder, money, orderState, plainReason, rangeOf, share, stateName, sumOf, topBy } from './shape';

describe('the Amazon dashboard sums', () => {
  it('takes the last full days and the same number before them', () => {
    expect(rangeOf('7', '2026-12-27')).toEqual({ key: '7', days: 7, from: '2026-12-20', to: '2026-12-26', prevFrom: '2026-12-13', prevTo: '2026-12-19' });
    expect(rangeOf('nonsense', '2026-12-27')).toMatchObject({ key: '30', from: '2026-11-27', to: '2026-12-26', prevFrom: '2026-10-28' });
    expect(eachDay('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });

  it('compares with the period before without inventing a rise from nothing', () => {
    expect(change(150, 100)).toBe(50);
    expect(change(50, 100)).toBe(-50);
    expect(change(10, 0)).toBeNull();
    expect(share(5, 200)).toBe(2.5);
    expect(share(5, 0)).toBeNull();
  });

  it('writes money in the store currency', () => {
    expect(money(246683.12, 'INR')).toBe('₹2,46,683');
    expect(money(368.46, 'USD')).toBe('$368.46');
    expect(money(null, 'INR')).toBe('');
  });

  it('makes a download a spreadsheet cannot be tricked by', () => {
    const out = csv(['Product', 'Units', 'Sales'], [['Chips, 200g "family"', 3, 1198.456], ['=HYPERLINK("x")', 1, null], ['-5 offer', 0, 0]]);
    expect(out).toBe('\uFEFFProduct,Units,Sales\r\n"Chips, 200g ""family""",3,1198.46\r\n"\'=HYPERLINK(""x"")",1,\r\n\'-5 offer,0,0\r\n');
    expect(csv(['n'], [[-5]])).toContain('\r\n-5\r\n'); // a real negative number stays a number
  });

  it('adds rows up and names the top groups', () => {
    expect(sumOf([{ units: 2, revenue: 10.1 }, { units: 3, revenue: 20.2, sessions: 7 }])).toEqual({ units: 5, revenue: 30.3, orderItems: 0, sessions: 7, pageViews: 0 });
    const top = topBy([{ s: 'KERALA', q: 2, p: 100 }, { s: 'KERALA', q: 1, p: 50 }, { s: null, q: 1, p: 10 }, { s: 'GOA', q: 5, p: 20 }], (r) => r.s, (r) => ({ qty: r.q, value: r.p }), 2);
    expect(top).toEqual([{ name: 'GOA', qty: 5, value: 20 }, { name: 'KERALA', qty: 3, value: 150 }]);
  });

  it('puts Amazon statuses and return reasons in plain words', () => {
    expect(orderState('Shipped - Delivered to Buyer')).toBe('Shipped');
    expect(orderState('Pending - Waiting for Pick Up')).toBe('Pending');
    expect(orderState('Shipped - Returned to Seller')).toBe('Returned');
    expect(orderState('Cancelled')).toBe('Cancelled');
    expect(plainReason('UNWANTED_ITEM')).toBe('No longer wanted');
    expect(plainReason('CR-DEFECTIVE')).toBe('Defective');
    expect(plainReason('UND_UNKNOWN')).toBe('Could not be delivered');
    expect(plainReason('UNDELIVERABLE_UNKNOWN')).toBe('Could not be delivered');
    expect(plainReason('UNDELIVERABLE_REFUSED')).toBe('Customer refused delivery');
    expect(plainReason('SWITCHEROO')).toBe('A different item was sent back');
    expect(plainReason('SOME_NEW_CODE')).toBe('Some new code');
    expect(plainReason('')).toBe('Not given');
  });

  it('adds one state up under one name and leaves stock withdrawals out of orders', () => {
    expect(stateName('MP', 'IN')).toBe('MADHYA PRADESH');
    expect(stateName(' tamil  nadu ', 'IN')).toBe('TAMIL NADU');
    expect(stateName('T.N.', 'IN')).toBe('TAMIL NADU');
    expect(stateName('GA', 'US')).toBe('GA');
    expect(stateName('', 'IN')).toBeNull();
    expect(isCustomerOrder('Amazon.in')).toBe(true);
    expect(isCustomerOrder('Non-Amazon')).toBe(false);
    expect(isCustomerOrder(null)).toBe(true);
  });
});
