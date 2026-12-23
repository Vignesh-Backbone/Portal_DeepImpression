import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { FlipkartPo } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { failure } from '@/lib/finance/guard';
import { arr, istToday, json, newId, obj } from '@/lib/retail/server';
import { cleanPoNo, dueDate, moneyOf, type Grn, type Receipt } from '@/lib/flipkartPo/rules';
import { PoError, bad, changePo, escalate, factsOf, linkClient, requirePos } from '@/lib/flipkartPo/server';
import { isoDay, poFields } from '@/lib/flipkartPo/schemas';

const schema = z.discriminatedUnion('action', [
  poFields.extend({ action: z.literal('edit') }),
  z.object({ action: z.literal('confirm') }),
  z.object({ action: z.literal('delivery'), date: isoDay }),
  z.object({ action: z.literal('receipt'), date: isoDay, amount: z.number().positive('Give the amount received.').max(1e10), utr: z.string().trim().max(60).nullish(), note: z.string().trim().max(500).nullish(), settles: z.boolean() }),
  z.object({ action: z.literal('removeReceipt'), id: z.string().min(1) }),
  z.object({ action: z.literal('escalate') }),
  z.object({ action: z.literal('cancel'), reason: z.string().trim().min(3, 'Say why it is cancelled.').max(300) }),
  z.object({ action: z.literal('reopen') }),
]);
const rs = (v: number) => `₹${v.toLocaleString('en-IN')}`;

/** One step on a PO. GRN has its own address (it comes with the slip). */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { user, error } = await requirePos(true);
  if (error) return error;
  const { id } = await props.params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Check the form.');
  const po = await prisma.flipkartPo.findUnique({ where: { id } });
  if (!po) return bad('Not found', 404);
  try { return NextResponse.json({ data: await run(po, parsed.data, user.name) }); }
  catch (e) { return e instanceof PoError ? bad(e.message, e.status) : failure(e); }
}

async function run(po: FlipkartPo, d: z.infer<typeof schema>, by: string): Promise<FlipkartPo> {
  if (po.cancelledAt && d.action !== 'reopen') throw new PoError('This PO is cancelled.');
  const receipts = arr<Receipt>(po.receipts);
  switch (d.action) {
    case 'edit': {
      const { action: _, lines, ...rest } = d, poNo = cleanPoNo(d.poNo);
      if (poNo !== po.poNo && await prisma.flipkartPo.findUnique({ where: { poNo }, select: { id: true } })) throw new PoError(`PO ${poNo} is already in the tracker.`, 409);
      // new payment terms move the due date of a GRN already entered
      const grn = obj<Grn>(po.grn), days = d.paymentDays ?? po.paymentDays;
      return changePo(po, { ...rest, ...(grn && days !== po.paymentDays ? { dueOn: dueDate(grn.date, days) } : {}), poNo, clientId: await linkClient(d.brandName, d.clientId === undefined && d.brandName === po.brandName ? po.clientId : d.clientId), ...(lines ? { lines: json(lines) } : {}), needsCheck: false }, by, po.needsCheck ? 'PO checked and corrected' : 'PO details changed');
    }
    case 'confirm': return changePo(po, { needsCheck: false }, by, 'PO checked');
    case 'delivery':
      if (d.date < po.poDate) throw new PoError('The delivery date cannot be before the PO date.');
      return changePo(po, { deliveryDate: d.date, needsCheck: false }, by, po.deliveryDate ? `Delivery date changed from ${po.deliveryDate} to ${d.date}` : `Delivery date ${d.date}`);
    case 'receipt': {
      const f = factsOf(po);
      if (!f.grn) throw new PoError('Add the GRN first.');
      if (d.date > istToday()) throw new PoError('The payment date cannot be in the future.');
      const left = moneyOf(f).outstanding;
      if (left <= 0) throw new PoError('This PO is already fully paid.');
      if (d.amount > left + 1) throw new PoError(`That is more than the ${rs(left)} pending. Check the amount.`);
      const r: Receipt = { id: newId(), date: d.date, amount: d.amount, utr: d.utr || null, note: d.note || null, settles: d.settles, by, at: new Date().toISOString() };
      return changePo(po, { receipts: json([...receipts, r]) }, by, `Payment ${rs(d.amount)} received on ${d.date}${d.settles && d.amount < left - 1 ? `, closed with ${rs(left - d.amount)} deducted` : ''}`);
    }
    case 'removeReceipt': {
      const r = receipts.find((x) => x.id === d.id);
      if (!r) throw new PoError('That payment was not found.', 404);
      return changePo(po, { receipts: json(receipts.filter((x) => x.id !== d.id)) }, by, `Payment ${rs(r.amount)} of ${r.date} removed`);
    }
    case 'escalate': return escalate(po, by);
    case 'cancel':
      if (receipts.length) throw new PoError('This PO has a payment recorded, so it cannot be cancelled.');
      return changePo(po, { cancelledAt: new Date(), cancelReason: d.reason }, by, `Cancelled: ${d.reason}`);
    case 'reopen': return changePo(po, { cancelledAt: null, cancelReason: null }, by, 'Opened again');
  }
}
