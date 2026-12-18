/** What each step of a retail order does to it. Used by the Retail page (staff) and, for confirming, by the brand's login. */
import type { Prisma, RetailOrder } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { RetailError, canApprovePayout } from './access';
import { addDays, orderMoney, payoutFor, r2, type Appointment, type Discrepancy, type Payout, type Receipt, type RetailLine } from './math';
import type { Action } from './schemas';
import { arr, checkAgainstMaster, istToday, json, newId, obj, postPayout, postReceipt, saveOrder } from './server';

const ANJU = 'c493nlazeaubf233ra73l5a5o', WASEEM = 'ctyoulvxxqoct8mrrpau0zcu8';
export interface Actor { id: string | null; name: string; client?: boolean }

const need = (ok: unknown, msg: string) => { if (!ok) throw new RetailError(msg); };

export async function applyAction(o: RetailOrder, a: Action, by: Actor): Promise<RetailOrder> {
  const lines = arr<RetailLine>(o.lines);
  const stamp = { at: new Date().toISOString(), by: by.name };
  if (o.cancelledAt && a.action !== 'notes') throw new RetailError('This order is cancelled.');
  const brand = await prisma.retailBrand.findUnique({ where: { id: o.brandId } });
  need(brand, 'The brand of this order was removed.');

  let data: Prisma.RetailOrderUpdateInput;
  switch (a.action) {
    case 'correctPo': {
      need(!obj(o.brandPo), 'The PO has already gone to the brand. Cancel this order and record the new PO instead.');
      const fresh = await checkAgainstMaster(brand!, a.lines, a.pricesExGst, o.partnerId);
      data = { partnerPoNo: a.partnerPoNo, partnerPoDate: a.partnerPoDate, pricesExGst: a.pricesExGst, lines: json(fresh) };
      break;
    }
    case 'recheck': {
      need(!obj(o.brandPo), 'The PO has already gone to the brand.');
      const input = lines.map((l) => ({ sku: l.sku, asin: l.asin, qty: l.qty, price: o.pricesExGst ? l.poPrice / (1 + l.gstRate) : l.poPrice }));
      data = { lines: json(await checkAgainstMaster(brand!, input, o.pricesExGst, o.partnerId)) };
      break;
    }
    case 'brandPo':
      need(o.priceIssues === 0, 'Fix the price mismatches first: the PO waits for a corrected one.');
      data = { brandPo: json({ no: a.no, date: a.date, ...stamp }) };
      break;
    case 'confirm': {
      need(obj(o.brandPo), 'The PO has not gone to the brand yet.');
      need(!obj(o.grn), 'The GRN is already in.');
      const q = new Map(a.lines.map((l) => [l.sku, l.qty]));
      const next = lines.map((l) => ({ ...l, confirmedQty: Math.min(l.qty, q.get(l.sku) ?? l.qty) }));
      data = { lines: json(next), confirmation: json({ ...stamp, byClient: !!by.client, deliverBy: a.deliverBy || null, note: a.note || null }) };
      if (by.client) for (const id of [ANJU, WASEEM]) await createNotification(id, 'SYSTEM', `${o.brandName} confirmed ${o.number}`, `Stock confirmed for ${o.partnerName} PO ${o.partnerPoNo}${a.deliverBy ? `, ready by ${a.deliverBy}` : ''}. Book the appointment.`, `/retail?order=${o.id}`, { email: false });
      break;
    }
    case 'delivery': data = { delivery: a.delivery }; break;
    case 'invoice': data = { invoice: json({ no: a.no, date: a.date, amount: a.amount, ...stamp }) }; break;
    case 'eway': data = { ewayBill: json({ no: a.no, date: a.date, ...stamp }) }; break;
    case 'brandInvoice': data = { brandInvoice: json({ no: a.no, date: a.date, amount: a.amount, ...stamp }) }; break;
    case 'appointment': {
      need(obj(o.confirmation), 'Wait for the brand to confirm stock before booking.');
      const list = arr<Appointment>(o.appointments);
      const row: Appointment = { id: a.id || newId(), ref: a.ref || null, fc: a.fc || null, date: a.date, slot: a.slot || null, units: a.units, vehicle: a.vehicle || null, status: a.status, note: a.note || null, byName: by.name };
      const i = list.findIndex((x) => x.id === row.id);
      if (i >= 0) list[i] = row; else list.push(row);
      data = { appointments: json(list) };
      break;
    }
    case 'grn': {
      need(obj(o.confirmation), 'The brand has not confirmed this order.');
      const g = new Map(a.lines.map((l) => [l.sku, l]));
      const next = lines.map((l) => { const x = g.get(l.sku); return x ? { ...l, grnQty: x.grnQty, damaged: x.damaged } : l; });
      const appts = arr<Appointment>(o.appointments).map((x) => (x.status === 'BOOKED' || x.status === 'RESCHEDULED' ? { ...x, status: 'DELIVERED' as const } : x));
      data = { lines: json(next), grn: json({ date: a.date, no: a.no || null, ...stamp }), appointments: json(appts) };
      break;
    }
    case 'receipt': {
      need(obj(o.grn), 'Record the GRN first: the partner pays against what it received.');
      const money = orderMoney(lines, arr<Receipt>(o.receipts), arr<Payout>(o.payouts));
      need(a.amount <= money.outstanding + 1, `That is more than the ₹${money.outstanding.toLocaleString('en-IN')} still due on this order.`);
      const owed = arr<Payout>(o.payouts).reduce((s, p) => s + p.amount, 0);
      const share = payoutFor(a.amount, money.partnerValue, money.brandValue, owed);
      const r: Receipt = { id: newId(), date: a.date, amount: r2(a.amount), utr: a.utr || null, note: a.note || null, byName: by.name, at: stamp.at };
      r.ledgerId = await postReceipt(o, brand!, r, share, by.id ?? '');
      r.posted = true;
      const payouts = arr<Payout>(o.payouts);
      if (share > 0) payouts.push({ id: newId(), receiptId: r.id, amount: share, dueOn: addDays(a.date, brand!.payoutDays), status: 'PENDING' });
      data = { receipts: json([...arr<Receipt>(o.receipts), r]), payouts: json(payouts) };
      if (share > 0) for (const id of [ANJU, WASEEM]) await createNotification(id, 'SYSTEM', `Approve brand payout: ${o.brandName}`, `${o.partnerName} paid ₹${a.amount.toLocaleString('en-IN')} on ${o.number}. Pay ${o.brandName} ₹${share.toLocaleString('en-IN')} by ${addDays(a.date, brand!.payoutDays)}.`, `/retail?order=${o.id}`, { email: false });
      break;
    }
    case 'approvePayout': {
      need(by.id && canApprovePayout({ id: by.id }), 'Only Anju or Waseem can approve a payout to a brand.');
      const list = arr<Payout>(o.payouts);
      const p = list.find((x) => x.id === a.payoutId);
      need(p && p.status === 'PENDING', 'That payout is not waiting for approval.');
      Object.assign(p!, { status: 'APPROVED', approvedBy: by.name, approvedAt: stamp.at });
      data = { payouts: json(list) };
      break;
    }
    case 'payoutPaid': {
      const list = arr<Payout>(o.payouts);
      const p = list.find((x) => x.id === a.payoutId);
      need(p && p.status === 'APPROVED', 'Only an approved payout can be marked paid.');
      Object.assign(p!, { status: 'PAID', paidOn: a.paidOn, utr: a.utr, paidBy: by.name });
      p!.ledgerId = await postPayout(o, brand!, p!, by.id ?? '');
      data = { payouts: json(list) };
      break;
    }
    case 'discrepancy': {
      const d: Discrepancy = { id: newId(), kind: a.kind, amount: a.amount ?? null, note: a.note, shared: a.shared, sharedAt: a.shared ? stamp.at : null, byName: by.name, at: stamp.at };
      data = { discrepancies: json([...arr<Discrepancy>(o.discrepancies), d]) };
      break;
    }
    case 'discrepancyShared': {
      const list = arr<Discrepancy>(o.discrepancies).map((d) => (d.id === a.id ? { ...d, shared: true, sharedAt: stamp.at } : d));
      data = { discrepancies: json(list) };
      break;
    }
    case 'cancel':
      need(!arr<Receipt>(o.receipts).length, 'Money has been received on this order: it cannot be cancelled.');
      data = { cancelledAt: new Date(), cancelReason: a.reason };
      break;
    case 'notes': data = { notes: a.notes || null }; break;
  }
  return saveOrder(o.id, data);
}

export { istToday };
