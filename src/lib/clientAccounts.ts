/**
 * A brand's seller and vendor accounts as kept on the client: which legal entity, which market, which platforms,
 * and where its data comes from. No database here.
 */
export interface PlatformLink { name: string; model: string | null }
export interface SellerAccount { legalName: string | null; market: string; platforms: PlatformLink[]; driveFolderId?: string | null }

/** Where a platform's numbers come from: Amazon through Kwick Metrics, everything else through the Grok automation. */
export const dataSourceOf = (platform: string): string => (/amazon/i.test(platform) ? 'Kwick Metrics' : 'Grok automation');

/** "SC" → "Seller Central", "VC" → "Vendor Central", "Min" → "Minutes"; anything else as written. */
export function modelLabel(model: string | null): string | null {
  const m = (model ?? '').trim();
  if (!m || /^yes$/i.test(m)) return null;
  const map: Record<string, string> = { SC: 'Seller Central', VC: 'Vendor Central', 'SC/VC': 'Seller + Vendor Central', MIN: 'Minutes' };
  return map[m.toUpperCase()] ?? m;
}

export function readAccounts(v: unknown): SellerAccount[] {
  if (!Array.isArray(v)) return [];
  return v.filter((a): a is SellerAccount => !!a && typeof a === 'object' && typeof (a as SellerAccount).market === 'string')
    .map((a) => ({ ...a, platforms: Array.isArray(a.platforms) ? a.platforms.filter((p) => p && typeof p.name === 'string') : [] }));
}

/* ── Brands under one client, each with its own ASINs ─────────────────────── */

export interface BrandAsin { asin: string; market: string }
export interface ClientBrand { name: string; driveFolderId?: string | null; asins: BrandAsin[] }

export const MAX_ASINS_PER_BRAND = 2000;
export const isAsin = (v: string): boolean => /^[A-Z0-9]{10}$/.test(v);

export function readBrands(v: unknown): ClientBrand[] {
  if (!Array.isArray(v)) return [];
  return v.filter((b): b is ClientBrand => !!b && typeof b === 'object' && typeof (b as ClientBrand).name === 'string')
    .map((b) => ({
      name: b.name,
      driveFolderId: b.driveFolderId ?? null,
      asins: Array.isArray(b.asins) ? b.asins.filter((a) => a && typeof a.asin === 'string' && typeof a.market === 'string') : [],
    }));
}

/** The markets a client sells in, from its accounts: "India, USA, UK" → ["India", "USA", "UK"]. */
export function marketsOf(accounts: SellerAccount[]): string[] {
  const out: string[] = [];
  for (const a of accounts) for (const m of a.market.split(/,|&|\band\b/i)) {
    const t = m.trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** ASINs from pasted text: one per line, or separated by commas or spaces; Amazon product links work too. */
export function parseAsins(text: string): { asins: string[]; bad: string[] } {
  const asins: string[] = []; const bad: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const t = raw.trim();
    if (!t) continue;
    const fromUrl = /\/(?:dp|gp\/product|product)\/([A-Za-z0-9]{10})(?:[/?#]|$)/.exec(t)?.[1];
    const v = (fromUrl ?? t).toUpperCase();
    if (isAsin(v)) { if (!asins.includes(v)) asins.push(v); } else bad.push(t);
  }
  return { asins, bad };
}

/** The first ASIN mapped to two brands in the same market, or null. A product belongs to one brand. */
export function asinClash(brands: ClientBrand[]): { asin: string; market: string; brands: [string, string] } | null {
  const seen = new Map<string, string>();
  for (const b of brands) for (const a of b.asins) {
    const key = `${a.market.toLowerCase()}|${a.asin}`;
    const other = seen.get(key);
    if (other && other !== b.name) return { asin: a.asin, market: a.market, brands: [other, b.name] };
    seen.set(key, b.name);
  }
  return null;
}

/* ── Platform logos (files in public/platform-logos) ──────────────────────── */

const PLATFORM_LOGOS: [RegExp, string][] = [
  [/amazon/i, 'amazon'], [/flipkart/i, 'flipkart'], [/noon/i, 'noon'], [/blink ?it/i, 'blinkit'], [/big ?basket/i, 'bigbasket'],
  [/instamart|swiggy/i, 'instamart'], [/zepto/i, 'zepto'], [/myntra/i, 'myntra'], [/meesho/i, 'meesho'], [/first ?club/i, 'first-club'],
];

/** The logo for a platform name ("Amazon", "Swiggy Instamart"…), or null when there is none. */
export function platformLogo(platform: string): string | null {
  const hit = PLATFORM_LOGOS.find(([re]) => re.test(platform));
  return hit ? `/platform-logos/${hit[1]}.webp` : null;
}
