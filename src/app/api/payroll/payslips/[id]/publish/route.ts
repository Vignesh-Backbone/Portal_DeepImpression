import { NextRequest, NextResponse } from 'next/server';
import { pingUser } from '@/lib/realtime';
import { pushToUser } from '@/lib/push';
import { loadCompany } from '@/lib/company';
import { payslipCompany } from '@/lib/payslip/companyInfo';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { deliverPayslipToDrive } from '@/lib/payslip/deliverPayslip';
import type { Payslip } from '@/types';

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if ((session.user as any).role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await params;
  const payslip = await prisma.payslip.findUnique({ where: { id } });
  if (!payslip) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (payslip.status !== 'DRAFT') return NextResponse.json({ error: 'Only DRAFT payslips can be published' }, { status: 400 });

  const company = payslipCompany(await loadCompany());

  // Save the PDF to Google Drive, shared with just this employee (skipped when Drive is not connected;
  // the PDF is then built on demand). A Drive problem must not block publishing.
  let delivery: Awaited<ReturnType<typeof deliverPayslipToDrive>> = null;
  try {
    const owner = await prisma.user.findUnique({ where: { id: payslip.userId }, select: { email: true } });
    if (owner) delivery = await deliverPayslipToDrive(payslip as unknown as Payslip, company, owner.email);
  } catch (e) {
    console.error(`Drive delivery failed for payslip ${id}:`, (e as Error).message);
  }

  const updated = await prisma.payslip.update({
    where: { id },
    data:  { status: 'PUBLISHED', publishedAt: new Date(), ...(delivery ? { pdfUrl: delivery.link, driveFileId: delivery.driveFileId } : {}) },
  });

  await prisma.notification.create({
    data: {
      userId:  payslip.userId,
      type:    'SYSTEM',
      title:   'Payslip Published',
      body:    `Your payslip for ${payslip.payPeriod} is now available.`,
      linkUrl: '/payslips',
    },
  });
  await pingUser(payslip.userId);
  await pushToUser(payslip.userId, { title: 'Payslip available', body: 'Your new payslip is ready to view.', url: '/payslips', tag: 'payslip' });

  return NextResponse.json({ data: updated });
}
