import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { failure } from '@/lib/finance/guard';
import { arr, istToday, json } from '@/lib/retail/server';
import { dueDate, moneyOf, type Grn } from '@/lib/flipkartPo/rules';
import { PoError, bad, changePo, invoicesOf, requirePos, savePoFile, view, withInvoice, type PoFile } from '@/lib/flipkartPo/server';
import { isoDay } from '@/lib/flipkartPo/schemas';

export const maxDuration = 60;
const schema = z.object({ invoiceId: z.string().min(1, 'Add the invoice first.'), date: isoDay, no: z.string().trim().max(60), value: z.coerce.number().positive('Give the GRN value.').max(1e10), units: z.coerce.number().min(0).max(1e8) });

/** The GRN of one invoice: date, value and slip. The payment falls due the PO's payment days (30) after the date. Saving again corrects it. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { user, error } = await requirePos(true);
  if (error) return error;
  const { id } = await props.params;
  const form = await req.formData().catch(() => null);
  const p = schema.safeParse(Object.fromEntries(['invoiceId', 'date', 'no', 'value', 'units'].map((k) => [k, String(form?.get(k) ?? '')])));
  if (!p.success) return bad(p.error.issues[0]?.message ?? 'Check the form.');
  const po = await prisma.flipkartPo.findUnique({ where: { id } });
  if (!po) return bad('Not found', 404);
  const d = p.data, file = form?.get('file'), files = arr<PoFile>(po.files), inv = invoicesOf(po).find((i) => i.id === d.invoiceId);
  // a slip uploaded before invoices were added has no invoice on it: it counts for the PO's first one
  const hasSlip = files.some((x) => x.kind === 'GRN_SLIP' && (x.inv ?? 'first') === d.invoiceId);
  if (po.cancelledAt) return bad('This PO is cancelled.');
  if (po.needsCheck) return bad('Check the PO first.');
  if (!inv) return bad('That invoice was not found.', 404);
  if (d.date > istToday()) return bad('The GRN date cannot be in the future.');
  if (d.date < inv.date) return bad('The GRN date cannot be before the invoice date.');
  if (!(file instanceof File && file.size) && !hasSlip) return bad('Upload the GRN slip.');
  if (moneyOf(inv).paid > d.value + 1) return bad('The GRN value is less than what has already been paid.');
  try {
    const saved = file instanceof File && file.size ? { ...(await savePoFile(po, 'GRN_SLIP', file.name, Buffer.from(await file.arrayBuffer()), user.name)), inv: inv.id } : null;
    const grn: Grn = { date: d.date, no: d.no || null, value: d.value, units: d.units || null, by: user.name, at: new Date().toISOString() };
    const dueOn = dueDate(d.date, po.paymentDays);
    const data = await changePo(po, { invoices: withInvoice(po, inv.id, { ...inv, grn, dueOn }), ...(saved ? { files: json([...files, saved]) } : {}) }, user.name, `Invoice ${inv.no}: GRN ${d.date}, ₹${d.value.toLocaleString('en-IN')}. Payment due ${dueOn}`);
    return NextResponse.json({ data: view(data) });
  } catch (e) { return e instanceof PoError ? bad(e.message, e.status) : failure(e); }
}
