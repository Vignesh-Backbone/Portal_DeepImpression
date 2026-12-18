import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { arr, istToday } from '@/lib/retail/server';
import { addDays, orderMoney, type Payout, type Receipt, type RetailLine } from '@/lib/retail/math';

const ANJU = 'c493nlazeaubf233ra73l5a5o', WASEEM = 'ctyoulvxxqoct8mrrpau0zcu8';

/**
 * Daily, 10:00 IST: tells Anju and Waseem (bell only, no email) which brand payouts fall due in the next 2 days or are
 * late, and which partner payments are past their due date (GRN + 45 days). Nothing is sent to brands or partners.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  const today = istToday(), soon = addDays(today, 2);
  const orders = await prisma.retailOrder.findMany({ where: { stage: { in: ['PAYMENT', 'PAYOUT'] } } });
  const payouts: string[] = [], overdue: string[] = [];
  for (const o of orders) {
    for (const p of arr<Payout>(o.payouts)) if (p.status !== 'PAID' && p.dueOn <= soon) payouts.push(`${o.brandName} ₹${p.amount.toLocaleString('en-IN')} (${o.number}, ${p.dueOn < today ? 'late' : `due ${p.dueOn}`}, ${p.status.toLowerCase()})`);
    const left = orderMoney(arr<RetailLine>(o.lines), arr<Receipt>(o.receipts), arr<Payout>(o.payouts)).outstanding;
    if (o.paymentDueOn && o.paymentDueOn < today && left > 0.5) overdue.push(`${o.partnerName} ₹${left.toLocaleString('en-IN')} on ${o.number} (due ${o.paymentDueOn})`);
  }
  const lines = [...(payouts.length ? [`Brand payouts: ${payouts.join('; ')}`] : []), ...(overdue.length ? [`Partner payments overdue: ${overdue.join('; ')}`] : [])];
  if (lines.length) for (const id of [ANJU, WASEEM]) await createNotification(id, 'SYSTEM', 'Retail money due', lines.join('\n'), '/retail', { email: false });
  return NextResponse.json({ ok: true, payouts: payouts.length, overdue: overdue.length });
}
