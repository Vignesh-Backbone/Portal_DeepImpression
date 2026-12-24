import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { FlipkartPo } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { failure } from '@/lib/finance/guard';
import { istToday, json, newId } from '@/lib/retail/server';
import { dueDate, cleanPoNo, moneyOf, type Invoice, type Receipt } from '@/lib/flipkartPo/rules';
import { PoError, bad, changePo, escalate, invoicesOf, linkClient, requirePos, view, withInvoice } from '@/lib/flipkartPo/server';
import { isoDay, poFields } from '@/lib/flipkartPo/schemas';

const schema = z.discriminatedUnion('action', [
  poFields.extend({ action: z.literal('edit') }),
  z.object({ action: z.literal('confirm') }),
  z.object({ action: z.literal('delivery'), date: isoDay }),
  /** adds an invoice against the PO, or corrects one (id) */
  z.object({ action: z.literal('invoice'), id: z.string().min(1).optional(), no: z.string().trim().min(1, 'Give the invoice number.').max(60), date: isoDay, value: z.number().positive('Give the invoice value.').max(1e10), units: z.number().positive().max(1e8).nullish() }),
  z.object({ action: z.literal('removeInvoice'), id: z.string().min(1) }),
  z.object({ action: z.literal('receipt'), invoiceId: z.string().min(1), date: isoDay, amount: z.number().positive('Give the amount received.').max(1e10), utr: z.string().trim().max(60).nullish(), note: z.string().trim().max(500).nullish(), settles: z.boolean() }),
  z.object({ action: z.literal('removeReceipt'), invoiceId: z.string().min(1), id: z.string().min(1) }),
  z.object({ action: z.literal('escalate'), invoiceId: z.string().min(1) }),
  z.object({ action: z.literal('cancel'), reason: z.string().trim().min(3, 'Say why it is cancelled.').max(300) }),
  z.object({ action: z.literal('reopen') }),
]);
const rs = (v: number) => `₹${v.toLocaleString('en-IN')}`;

/** One step on a PO or on one of its invoices. GRN has its own address (it comes with the slip). */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { user, error } = await requirePos(true);
  if (error) return error;
  const { id } = await props.params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Check the form.');
  const po = await prisma.flipkartPo.findUnique({ where: { id } });
  if (!po) return bad('Not found', 404);
  try { return NextResponse.json({ data: view(await run(po, parsed.data, user.name)) }); }
  catch (e) { return e instanceof PoError ? bad(e.message, e.status) : failure(e); }
}

async function run(po: FlipkartPo, d: z.infer<typeof schema>, by: string): Promise<FlipkartPo> {
  if (po.cancelledAt && d.action !== 'reopen') throw new PoError('This PO is cancelled.');
  const invoices = invoicesOf(po), paidAny = invoices.some((i) => i.receipts.length);
  const find = (id: string) => { const i = invoices.find((x) => x.id === id); if (!i) throw new PoError('That invoice was not found.', 404); return i; };
  switch (d.action) {
    case 'edit': {
      const { action: _, lines, ...rest } = d, poNo = cleanPoNo(d.poNo);
      if (poNo !== po.poNo && await prisma.flipkartPo.findUnique({ where: { poNo }, select: { id: true } })) throw new PoError(`PO ${poNo} is already in the tracker.`, 409);
      // new payment terms move the due date of every GRN already entered
      const days = d.paymentDays ?? po.paymentDays;
      return changePo(po, { ...rest, ...(days !== po.paymentDays ? { invoices: json(invoices.map((i) => (i.grn ? { ...i, dueOn: dueDate(i.grn.date, days) } : i))) } : {}), poNo, clientId: await linkClient(d.brandName, d.clientId === undefined && d.brandName === po.brandName ? po.clientId : d.clientId), ...(lines ? { lines: json(lines) } : {}), needsCheck: false }, by, po.needsCheck ? 'PO checked and corrected' : 'PO details changed');
    }
    case 'confirm': return changePo(po, { needsCheck: false }, by, 'PO checked');
    case 'delivery':
      if (d.date < po.poDate) throw new PoError('The delivery date cannot be before the PO date.');
      return changePo(po, { deliveryDate: d.date, needsCheck: false }, by, po.deliveryDate ? `Delivery date changed from ${po.deliveryDate} to ${d.date}` : `Delivery date ${d.date}`);
    case 'invoice': {
      if (po.needsCheck) throw new PoError('Check the PO first.');
      if (d.date > istToday()) throw new PoError('The invoice date cannot be in the future.');
      if (d.date < po.poDate) throw new PoError('The invoice date cannot be before the PO date.');
      const no = d.no.replace(/\s+/g, ' '), old = d.id ? find(d.id) : null;
      if (invoices.some((i) => i.id !== d.id && cleanPoNo(i.no) === cleanPoNo(no))) throw new PoError(`Invoice ${no} is already on this PO.`, 409);
      if (old?.grn && old.grn.date < d.date) throw new PoError('The invoice date cannot be after its GRN date.');
      const inv: Invoice = old ? { ...old, no, date: d.date, value: d.value, units: d.units ?? null }
        : { id: newId(), no, date: d.date, value: d.value, units: d.units ?? null, grn: null, dueOn: null, receipts: [], escalatedAt: null, escalation: null, by, at: new Date().toISOString() };
      return changePo(po, { invoices: old ? withInvoice(po, old.id, inv) : json([...invoices, inv]) }, by, old ? `Invoice ${old.no} corrected: ${no}, ${d.date}, ${rs(d.value)}` : `Invoice ${no} of ${d.date}, ${rs(d.value)}`);
    }
    case 'removeInvoice': {
      const inv = find(d.id);
      if (inv.receipts.length) throw new PoError('This invoice has a payment recorded, so it cannot be removed.');
      return changePo(po, { invoices: withInvoice(po, inv.id, null) }, by, `Invoice ${inv.no} removed${inv.grn ? ', with its GRN' : ''}`);
    }
    case 'receipt': {
      const inv = find(d.invoiceId);
      if (!inv.grn) throw new PoError('Add the GRN first.');
      if (d.date > istToday()) throw new PoError('The payment date cannot be in the future.');
      const left = moneyOf(inv).outstanding;
      if (left <= 0) throw new PoError('This invoice is already fully paid.');
      if (d.amount > left + 1) throw new PoError(`That is more than the ${rs(left)} pending. Check the amount.`);
      const r: Receipt = { id: newId(), date: d.date, amount: d.amount, utr: d.utr || null, note: d.note || null, settles: d.settles, by, at: new Date().toISOString() };
      return changePo(po, { invoices: withInvoice(po, inv.id, { ...inv, receipts: [...inv.receipts, r] }) }, by, `Invoice ${inv.no}: payment ${rs(d.amount)} received on ${d.date}${d.settles && d.amount < left - 1 ? `, closed with ${rs(left - d.amount)} deducted` : ''}`);
    }
    case 'removeReceipt': {
      const inv = find(d.invoiceId), r = inv.receipts.find((x) => x.id === d.id);
      if (!r) throw new PoError('That payment was not found.', 404);
      return changePo(po, { invoices: withInvoice(po, inv.id, { ...inv, receipts: inv.receipts.filter((x) => x.id !== d.id) }) }, by, `Invoice ${inv.no}: payment ${rs(r.amount)} of ${r.date} removed`);
    }
    case 'escalate': return escalate(po, d.invoiceId, by);
    case 'cancel':
      if (paidAny) throw new PoError('This PO has a payment recorded, so it cannot be cancelled.');
      return changePo(po, { cancelledAt: new Date(), cancelReason: d.reason }, by, `Cancelled: ${d.reason}`);
    case 'reopen': return changePo(po, { cancelledAt: null, cancelReason: null }, by, 'Opened again');
  }
}
