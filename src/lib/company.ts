import { prisma } from '@/lib/prisma';

/**
 * The company's official details: BBONE Global Marketing Solutions Pvt Ltd, a private limited company registered in
 * Karnataka (name and state confirmed by Vineeth, 25 Dec 2026; GSTIN and registered office as held in Company settings
 * and on the client agreements). They fill in any detail an admin has not typed into Settings, and are never used to
 * overwrite something an admin entered.
 */
export const COMPANY_DEFAULTS = {
  legalName:       'BBONE Global Marketing Solutions Pvt Ltd',
  gstin:           '29AANCB9862B1ZA',
  // Registered office
  address:         'No.161, Ground Floor, Puttaiah Compound, 80 Ft Road, Ashwath Nagar, Bengaluru, Karnataka 560094',
  // Where the team works (Google Business listing)
  officeAddress:   'Door No. 119, Kovai Thirunagar, Kalapatti Main Road, Civil Aerodrome Post, Nehru Nagar West, Coimbatore, Tamil Nadu 641014',
  phone:           '+91 99472 90006',
  website:         'https://backboneindia.com/',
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
    name:          filled(s?.name) ?? 'Backbone',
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
