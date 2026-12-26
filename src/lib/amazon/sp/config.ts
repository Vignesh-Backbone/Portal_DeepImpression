import type { Region } from '../regions';

// Backbone's Selling Partner API (SP-API) app: a PUBLIC seller app, so each client brand authorises it from its own
// Seller Central. It is a different app from the Amazon Ads one, with its own keys. Nothing here talks to Amazon.

export interface SpCredentials { clientId: string; clientSecret: string; applicationId: string; draft: boolean }

/** All three are needed. AMAZON_SP_DRAFT=1 while the app is still in Draft at Amazon (adds version=beta to consent). */
export function spCredentials(env: Record<string, string | undefined> = process.env): SpCredentials | null {
  const clientId = env.AMAZON_SP_CLIENT_ID?.trim();
  const clientSecret = env.AMAZON_SP_CLIENT_SECRET?.trim();
  const applicationId = env.AMAZON_SP_APP_ID?.trim();
  if (!clientId || !clientSecret || !applicationId) return null;
  return { clientId, clientSecret, applicationId, draft: /^(1|true|yes|on)$/i.test(env.AMAZON_SP_DRAFT?.trim() ?? '') };
}

export function missingSpEnv(env: Record<string, string | undefined> = process.env): string[] {
  return ['AMAZON_SP_APP_ID', 'AMAZON_SP_CLIENT_ID', 'AMAZON_SP_CLIENT_SECRET'].filter((k) => !env[k]?.trim());
}

/** SP-API tokens are made at one address for every region. */
export const SP_TOKEN_URL = 'https://api.amazon.com/auth/o2/token';

export const SP_ENDPOINTS: Record<Region, string> = {
  NA: 'https://sellingpartnerapi-na.amazon.com',
  EU: 'https://sellingpartnerapi-eu.amazon.com',
  FE: 'https://sellingpartnerapi-fe.amazon.com',
};

export type SpKind = 'seller' | 'vendor';
export const isSpKind = (v: unknown): v is SpKind => v === 'seller' || v === 'vendor';

export interface SpMarketplace { country: string; label: string; sellerCentral: string; vendorCentral: string; marketplaceId: string; region: Region }

// The stores Backbone's clients sell in. India first: it is the default everywhere.
export const SP_MARKETPLACES: SpMarketplace[] = [
  { country: 'IN', label: 'India', sellerCentral: 'https://sellercentral.amazon.in', vendorCentral: 'https://www.vendorcentral.in', marketplaceId: 'A21TJRUUN4KGV', region: 'EU' },
  { country: 'AE', label: 'UAE', sellerCentral: 'https://sellercentral.amazon.ae', vendorCentral: 'https://vendorcentral.amazon.me', marketplaceId: 'A2VIGQ35RCS4UG', region: 'EU' },
  { country: 'SA', label: 'Saudi Arabia', sellerCentral: 'https://sellercentral.amazon.sa', vendorCentral: 'https://vendorcentral.amazon.me', marketplaceId: 'A17E79C6D8DWNP', region: 'EU' },
  { country: 'UK', label: 'United Kingdom', sellerCentral: 'https://sellercentral.amazon.co.uk', vendorCentral: 'https://vendorcentral.amazon.co.uk', marketplaceId: 'A1F83G8C2ARO7P', region: 'EU' },
  { country: 'US', label: 'United States', sellerCentral: 'https://sellercentral.amazon.com', vendorCentral: 'https://vendorcentral.amazon.com', marketplaceId: 'ATVPDKIKX0DER', region: 'NA' },
];

export const DEFAULT_COUNTRY = 'IN';

export function marketplaceFor(country: string | null | undefined): SpMarketplace | null {
  const cc = (country ?? '').trim().toUpperCase();
  return SP_MARKETPLACES.find((m) => m.country === cc) ?? null;
}

/** Amazon's own sites only: where a seller may be sent back to during the Appstore-started flow. */
export function isAmazonUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && (/(^|\.)amazon\.(com|in|ae|sa|me|co\.uk|de|fr|it|es|nl|se|pl|com\.tr|eg|com\.be|ca|com\.mx|com\.br|co\.jp|com\.au|sg|co\.za|ie)$/.test(u.hostname) || /(^|\.)vendorcentral\.in$/.test(u.hostname));
  } catch {
    return false;
  }
}
