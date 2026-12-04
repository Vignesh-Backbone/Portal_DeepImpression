import { prisma } from '@/lib/prisma';

/**
 * The company's official details, taken from the GST registration certificate (REG-06, issued 06/10/2026) and the
 * Google Business listing. They fill in any detail an admin has not typed into Settings, and are never used to
 * overwrite something an admin entered.
 */
export const COMPANY_DEFAULTS = {
  legalName:       'Deep Impression Marketing Systems',
  proprietor:      'Balakrishnan Vignesh',
  gstin:           '33AXGPV9637F2Z0',
  // Principal place of business on the GST certificate
  address:         'D No. 13A1, SF No. 521, P.S. Palayam, Palladam, Tiruppur, Tamil Nadu 641664',
  // Where the team works (Google Business listing)
  officeAddress:   'Door No. 119, Kovai Thirunagar, Kalapatti Main Road, Civil Aerodrome Post, Nehru Nagar West, Coimbatore, Tamil Nadu 641014',
  phone:           '+91 97156 42022',
  website:         'https://deepimpression.in',
} as const;

export interface CompanyDetails {
  name:          string;
  logoUrl:       string | null;
  payslipFooter: string | null;
  legalName:     string;
  gstin:         string;
  address:       string;
  officeAddress: string;
  phone:         string;
  website:       string;
}

type Stored = Partial<Record<'name' | 'logoUrl' | 'payslipFooter' | 'legalName' | 'gstin' | 'address' | 'officeAddress' | 'phone' | 'website', string | null>> | null | undefined;

const filled = (v: string | null | undefined) => (v && v.trim() ? v.trim() : undefined);

/** Stored values win; anything blank falls back to the official details. */
export function withCompanyDefaults(s: Stored): CompanyDetails {
  return {
    name:          filled(s?.name) ?? 'Deep Impression',
    logoUrl:       s?.logoUrl ?? null,
    payslipFooter: s?.payslipFooter ?? null,
    legalName:     filled(s?.legalName)     ?? COMPANY_DEFAULTS.legalName,
    gstin:         filled(s?.gstin)         ?? COMPANY_DEFAULTS.gstin,
    address:       filled(s?.address)       ?? COMPANY_DEFAULTS.address,
    officeAddress: filled(s?.officeAddress) ?? COMPANY_DEFAULTS.officeAddress,
    phone:         filled(s?.phone)         ?? COMPANY_DEFAULTS.phone,
    website:       filled(s?.website)       ?? COMPANY_DEFAULTS.website,
  };
}

/**
 * Reads the company settings with the official details filled in. The first time a detail is missing it is also saved,
 * so the database holds it too (only blank fields are written, never an admin's own entry).
 */
export async function loadCompany(): Promise<CompanyDetails> {
  const stored = await prisma.companySettings.findUnique({ where: { id: 'singleton' } });
  const merged = withCompanyDefaults(stored);

  const missing: Record<string, string> = {};
  for (const k of ['legalName', 'gstin', 'address', 'officeAddress', 'phone', 'website'] as const) {
    if (!filled((stored as Stored)?.[k])) missing[k] = merged[k];
  }
  if (Object.keys(missing).length) {
    try {
      await prisma.companySettings.upsert({ where: { id: 'singleton' }, update: missing, create: { id: 'singleton', name: merged.name, ...missing } });
    } catch (e) {
      console.error('company: could not save the official details', e); // reading still works from the defaults
    }
  }
  return merged;
}
