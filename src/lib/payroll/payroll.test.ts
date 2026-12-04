import { describe, expect, it } from 'vitest';
import { calculatePayroll } from './index';

const intern = {
  basic: 2_500, hra: 0, conveyance: 0, medicalAllowance: 0, specialAllowance: 0,
  bonus: 0, incentive: 0, incomeTax: 0, providentFund: 0, esi: 0, professionalTax: 0, otherDeductions: 0,
};
const staff = { ...intern, basic: 10_000, hra: 4_000, conveyance: 1_000, specialAllowance: 5_000, professionalTax: 200 };
const noLeave = { leaveUsed: 0, lopDays: 0, balanceAfter: 0 };

describe('calculatePayroll — fixed pay ÷ calendar days × paid days', () => {
  // October 2026 interns, matching what was actually paid on 6 Nov
  it.each([
    ['Aakaash', 11, 887.1],
    ['Abhitha', 12, 967.74],
  ])('%s: %d days clocked in', (_n, days, net) => {
    const r = calculatePayroll({ salary: intern, workingDays: 27, totalDays: 31, daysWorked: days, leave: noLeave });
    expect(r.totalNetPay).toBe(net);
    expect(Math.round(r.totalNetPay)).toBe(Math.round((2_500 / 31) * days));
    expect(r.grossEarnings).toBe(2_500);
    expect(r.paidDays).toBe(days);
    expect(r.lopDays).toBe(31 - days);
  });

  it('pays approved paid leave days on top of days worked', () => {
    // 20 days clocked in + 2 earned-leave days = 22 paid days of 30
    const r = calculatePayroll({ salary: staff, workingDays: 26, totalDays: 30, daysWorked: 20, leave: { leaveUsed: 2, lopDays: 0, balanceAfter: 1 } });
    expect(r.paidDays).toBe(22);
    expect(r.lopDeduction).toBe(5_333.33); // 20,000 ÷ 30 × 8
    expect(r.totalNetPay).toBe(20_000 - 5_333.33 - 200);
  });

  it('never pays more than the month or deducts more than the fixed pay', () => {
    expect(calculatePayroll({ salary: intern, workingDays: 27, totalDays: 31, daysWorked: 40, leave: noLeave }).lopDeduction).toBe(0);
    expect(calculatePayroll({ salary: intern, workingDays: 27, totalDays: 31, daysWorked: 0, leave: noLeave }).totalNetPay).toBe(0);
  });

  it('keeps bonus, incentive and encashment outside the day rate', () => {
    const r = calculatePayroll({ salary: { ...staff, bonus: 1_000 }, workingDays: 26, totalDays: 30, daysWorked: 30, leave: noLeave, encashment: { days: 2, amount: 1_600 } });
    expect(r.grossEarnings).toBe(20_000 + 1_000 + 1_600);
    expect(r.lopDeduction).toBe(0);
  });

  it('pays a positive adjustment as earnings, with its reason', () => {
    const r = calculatePayroll({ salary: staff, workingDays: 26, totalDays: 30, daysWorked: 30, leave: noLeave, adjustment: { amount: 1_333.33, reason: '2 extra days' } });
    expect(r.grossEarnings).toBe(21_333.33);
    expect(r.adjustment).toBe(1_333.33);
    expect(r.adjustmentReason).toBe('2 extra days');
    expect(r.totalNetPay).toBe(21_333.33 - 200);
  });

  it('takes a negative adjustment as a deduction', () => {
    const r = calculatePayroll({ salary: staff, workingDays: 26, totalDays: 30, daysWorked: 30, leave: noLeave, adjustment: { amount: -500, reason: 'Advance recovered' } });
    expect(r.grossEarnings).toBe(20_000);
    expect(r.totalDeductions).toBe(700);
    expect(r.totalNetPay).toBe(19_300);
  });

  it('ignores a zero or missing adjustment', () => {
    const r = calculatePayroll({ salary: staff, workingDays: 26, totalDays: 30, daysWorked: 30, leave: noLeave, adjustment: { amount: 0, reason: 'x' } });
    expect(r.adjustment).toBe(0);
    expect(r.adjustmentReason).toBeNull();
  });
});
