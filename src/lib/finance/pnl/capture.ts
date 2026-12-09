/** Database side of invoice / bill capture from mail. See docs.ts for the rules. */
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { sameDoc } from './docs';

export const docCapture = z.object({
  kind: z.enum(['SALES', 'PURCHASE']),                       // SALES = our invoice to a client · PURCHASE = a bill from a vendor
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-05.'),
  party: z.string().trim().min(1, 'Who is the invoice to or from?').max(200),
  amount: z.number().positive().finite(),                    // rupees, including GST
  docNo: z.string().trim().max(60).nullish(),
  messageId: z.string().max(300).nullish(),
  subject: z.string().max(500).nullish(),
  sender: z.string().max(200).nullish(),
});
export type DocCapture = z.infer<typeof docCapture>;

/** Records one invoice or bill seen in mail. The same one arriving again (same mail, a reminder, a forward) does nothing. */
export async function captureDoc(p: DocCapture) {
  const docNo = p.docNo?.trim() || null;
  const rows = await prisma.finDoc.findMany({ where: { kind: p.kind }, select: { id: true, kind: true, date: true, party: true, amount: true, docNo: true, ref: true } });
  const dup = rows.find((r) => sameDoc(r, { ...p, docNo }) || (!!p.messageId && r.ref === p.messageId && (!docNo || !r.docNo)));
  if (dup) return { result: 'duplicate' as const, id: dup.id };
  const row = await prisma.finDoc.create({
    data: { kind: p.kind, date: p.date, party: p.party, amount: Math.round(p.amount * 100) / 100, docNo, ref: p.messageId ?? null, subject: p.subject?.slice(0, 300) ?? null, sender: p.sender ?? null },
  });
  return { result: 'recorded' as const, id: row.id };
}
