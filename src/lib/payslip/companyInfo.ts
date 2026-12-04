import type { CompanyDetails } from '@/lib/company';
import type { CompanyInfo } from '@/lib/payslip/PayslipPDF';

/** The company block printed at the top of a payslip. */
export function payslipCompany(c: CompanyDetails): CompanyInfo {
  return { name: c.name, legalName: c.legalName, gstin: c.gstin, logoUrl: c.logoUrl, address: c.address, footer: c.payslipFooter ?? undefined };
}
