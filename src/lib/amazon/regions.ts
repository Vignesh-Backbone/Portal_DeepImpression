// The three Amazon Ads regions: where an admin gives consent, where tokens are made, and which API host serves which
// marketplaces. One refresh token works on all three API hosts, so profiles are looked up on each.

export type Region = 'NA' | 'EU' | 'FE';

export interface RegionInfo {
  region: Region;
  label: string;
  consentUrl: string;
  tokenUrl: string;
  profileUrl: string; // Login with Amazon's "who is this" endpoint, on the same domain as the token URL
  apiHost: string;
  countries: string[];
}

export const REGIONS: Record<Region, RegionInfo> = {
  NA: {
    region: 'NA', label: 'North America (US, CA, MX, BR)',
    consentUrl: 'https://www.amazon.com/ap/oa',
    tokenUrl: 'https://api.amazon.com/auth/o2/token',
    profileUrl: 'https://api.amazon.com/user/profile',
    apiHost: 'https://advertising-api.amazon.com',
    countries: ['US', 'CA', 'MX', 'BR'],
  },
  EU: {
    region: 'EU', label: 'Europe, Middle East, India (UK, DE, AE, IN, SA ...)',
    consentUrl: 'https://eu.account.amazon.com/ap/oa',
    tokenUrl: 'https://api.amazon.co.uk/auth/o2/token',
    profileUrl: 'https://api.amazon.co.uk/user/profile',
    apiHost: 'https://advertising-api-eu.amazon.com',
    countries: ['UK', 'GB', 'DE', 'FR', 'IT', 'ES', 'NL', 'AE', 'IN', 'SA', 'PL', 'TR', 'EG', 'SE', 'BE', 'IE', 'ZA'],
  },
  FE: {
    region: 'FE', label: 'Far East (JP, AU, SG)',
    consentUrl: 'https://apac.account.amazon.com/ap/oa',
    tokenUrl: 'https://api.amazon.co.jp/auth/o2/token',
    profileUrl: 'https://api.amazon.co.jp/user/profile',
    apiHost: 'https://advertising-api-fe.amazon.com',
    countries: ['JP', 'AU', 'SG'],
  },
};

export const REGION_LIST = Object.values(REGIONS);

export function isRegion(v: unknown): v is Region {
  return v === 'NA' || v === 'EU' || v === 'FE';
}

/** The region a marketplace belongs to, from its country code (null when unknown). */
export function regionForCountry(countryCode: string): Region | null {
  const cc = countryCode.toUpperCase();
  return REGION_LIST.find((r) => r.countries.includes(cc))?.region ?? null;
}
