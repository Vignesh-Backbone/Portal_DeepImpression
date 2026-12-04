import { generatePayslipBlob } from '@/lib/payslip/generatePayslipPDF';
import { driveSetup, shareWithEmail, uploadFile } from '@/lib/google/drive';
import { safeFileName } from '@/lib/fileSafety';
import type { Payslip } from '@/types';

// Where a payslip PDF goes when it is published.
//
//   Google Drive is connected  ->  the PDF is saved in YOUR Drive folder and shared with ONE person: that
//                                  employee's own email. The portal keeps only the link and the file id.
//   Not connected              ->  nothing is stored anywhere. The PDF is built on the spot, each time the
//                                  employee (or an admin) asks for it, and only after a sign-in check.
//
// Payslips are never written to the public file storage.

export type { CompanyInfo } from '@/lib/payslip/PayslipPDF';
import type { CompanyInfo } from '@/lib/payslip/PayslipPDF';

export interface Delivery { driveFileId: string; link: string }

export const payslipFileName = (p: { employeeName: string; payPeriod: string }) =>
  `${safeFileName(`Payslip ${p.employeeName} ${p.payPeriod}`, 'Payslip')}.pdf`;

export async function buildPayslipPdf(payslip: Payslip, company: CompanyInfo): Promise<Buffer> {
  const blob = await generatePayslipBlob(payslip, company);
  return Buffer.from(await blob.arrayBuffer());
}

/** Saves the PDF to Drive and shares it with the employee. Returns null when Drive is not connected. */
export async function deliverPayslipToDrive(payslip: Payslip, company: CompanyInfo, employeeEmail: string): Promise<Delivery | null> {
  const folder = (await driveSetup())?.folders.payslips;
  if (!folder) return null;

  const pdf = await buildPayslipPdf(payslip, company);
  const file = await uploadFile({ name: payslipFileName(payslip), mimeType: 'application/pdf', body: pdf, folderId: folder });
  await shareWithEmail(file.id, employeeEmail);
  return { driveFileId: file.id, link: file.webViewLink ?? `https://drive.google.com/file/d/${file.id}/view` };
}
