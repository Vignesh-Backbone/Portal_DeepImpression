import { NextRequest, NextResponse } from 'next/server';
import { loadCompany } from '@/lib/company';
import { payslipCompany } from '@/lib/payslip/companyInfo';
import { requireAuth } from '@/lib/requireAuth';
import { prisma } from '@/lib/prisma';
import { buildPayslipPdf, payslipFileName } from '@/lib/payslip/deliverPayslip';
import type { Payslip } from '@/types';

export const runtime = 'nodejs';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const isAdmin = user.role === 'ADMIN';
  const { id }  = await params;

  const payslip = await prisma.payslip.findUnique({ where: { id } });
  if (!payslip) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  if (!isAdmin && (payslip.userId !== user.id || payslip.status !== 'PUBLISHED')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // On Google Drive: send the person there. Google only opens it for the employee's own email.
  if (payslip.pdfUrl && payslip.driveFileId) {
    return NextResponse.redirect(payslip.pdfUrl);
  }

  // Not on Drive: build the PDF now and send it straight to this signed-in person. Nothing is stored.
  const company = payslipCompany(await loadCompany());

  try {
    const pdf = await buildPayslipPdf(payslip as unknown as Payslip, company);
    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': `attachment; filename="${payslipFileName(payslip)}"`,
        'Cache-Control':       'private, no-store',
      },
    });
  } catch (e) {
    console.error('PDF generation failed:', e);
    return NextResponse.json({ error: 'Failed to generate payslip PDF' }, { status: 500 });
  }
}
