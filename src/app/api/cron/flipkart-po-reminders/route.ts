import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { prisma } from '@/lib/prisma';
import { istToday } from '@/lib/retail/server';
import { AFAQ, PLATFORMS, WASEEM, platformOf, posLink, reminderFor, type Reminder } from '@/lib/flipkartPo/rules';
import { escalate, factsOf, poSettings, tell } from '@/lib/flipkartPo/server';

export const maxDuration = 60;

/**
 * Daily, 10:10 IST. Afaq: POs to check, delivery dates and GRNs that are missing, and payments due today or yesterday.
 * From two days after the due date the payment is escalated. Flipkart: by mail to Flipkart Minutes when that is
 * switched on, otherwise Afaq and Waseem are asked to send it. Blinkit: Afaq and Waseem are asked to raise a payment
 * query on its Partners Biz portal, the only place Blinkit takes them.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  const today = istToday(), by: Record<Reminder['key'], Reminder[]> = { check: [], delivery: [], grn: [], due: [], escalate: [], chase: [] };
  const pos = await prisma.flipkartPo.findMany({ orderBy: { poDate: 'asc' }, take: 5000 });
  for (const p of pos) { const r = reminderFor(factsOf(p), today); if (r) by[r.key].push(r); }
  // a reminder opens on the client's own page when its POs are all that client's
  const link = (l: Reminder[]) => posLink(l.map((r) => ({ id: r.id, clientId: pos.find((p) => p.id === r.id)?.clientId })));
  const lines = (l: Reminder[]) => l.map((r) => r.line).join('\n');

  const todo = [...by.check, ...by.delivery, ...by.grn];
  if (todo.length) await tell([AFAQ], `POs: ${todo.length} to update`, lines(todo), link(todo), false);
  if (by.due.length) await tell([AFAQ], `PO payment due: ${by.due.length} PO${by.due.length === 1 ? '' : 's'}`, lines(by.due), link(by.due), true);

  const { autoEscalate } = await poSettings(), sent: Reminder[] = [], ask: Reminder[] = [], portal: Reminder[] = [];
  for (const r of by.escalate) {
    if (PLATFORMS[platformOf(pos.find((p) => p.id === r.id)!.platform)].escalation === 'PORTAL') { portal.push(r); continue; }
    if (!autoEscalate) { ask.push(r); continue; }
    try { await escalate(pos.find((p) => p.id === r.id)!, 'Desk'); sent.push(r); } catch (e) { console.error('auto escalation', r.id, (e as Error).message); ask.push(r); }
  }
  if (sent.length) await tell([AFAQ, WASEEM], `Escalated to Flipkart Minutes: ${sent.length}`, lines(sent), link(sent), true);
  if (ask.length) await tell([AFAQ, WASEEM], `Flipkart payment overdue: send the escalation`, `${lines(ask)}\nIf it was paid, record the payment. If not, press Escalate.`, link(ask), true);
  if (portal.length) await tell([AFAQ, WASEEM], 'Blinkit payment overdue: raise it on the Partners Biz portal', `${lines(portal)}\nIf it was paid, record the payment. If not, raise a payment query on the Partners Biz portal, then press Raised with Blinkit on the PO.`, link(portal), true);
  if (by.chase.length) await tell([AFAQ, WASEEM], 'PO payments still unpaid', lines(by.chase), link(by.chase), true);
  return NextResponse.json({ ok: true, today, todo: todo.length, due: by.due.length, sent: sent.length, ask: ask.length, portal: portal.length, chase: by.chase.length });
}
