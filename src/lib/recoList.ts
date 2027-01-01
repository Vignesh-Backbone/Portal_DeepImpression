/**
 * "Reconciliations" in Desk (Vineeth, 1 Jan 2027): every brand's account reconciliation workbook on Drive in one
 * list, HAMMER's and any other client's. A workbook is "<Brand>_<Platform>_Account_Reco_<period>.xlsx" (see
 * brandReco.ts). This file is the rules only: whose a file is, and who may see it. No Drive, no database.
 */
export interface RecoName { brand: string; platform: string; period: string }
export type RecoOwner = { kind: 'private'; slug: string; label: string } | { kind: 'client'; clientId: string; label: string; accountLeadId: string | null } | { kind: 'none'; label: string };

/** Platforms whose name is more than one word, so "Brand_Swiggy_Instamart_Account_Reco" splits in the right place. */
const LONG_PLATFORMS = ['swiggy instamart', 'flipkart minutes', 'first club', 'amazon vendor', 'amazon seller', 'amazon uae', 'noon uae', 'noon ksa', 'big basket', 'jio mart'];
export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** "Double_Horse_Swiggy_Instamart_Account_Reco_Oct-Dec-2026.xlsx" is Double Horse, Swiggy Instamart, "Oct-Dec-2026". */
export function recoName(file: string): RecoName | null {
  const m = /^(.+?)[\s_-]+Account[\s_-]*Reco(?:nciliation)?[\s_-]*(.*?)\.xlsx?$/i.exec(file.trim());
  if (!m) return null;
  const words = m[1].split(/[\s_]+/).filter(Boolean);
  if (words.length < 2) return null;
  const two = words.slice(-2).join(' ').toLowerCase(), take = LONG_PLATFORMS.includes(two) && words.length > 2 ? 2 : 1;
  return { brand: words.slice(0, -take).join(' '), platform: words.slice(-take).join(' '), period: m[2].replace(/_/g, ' ').trim() };
}

/** Whose file this is: a private page's brand first (HAMMER), then a client by its name or one of its brands' names. */
export function recoOwner(brand: string, privates: { slug: string; label: string; prefix: string | null }[], clients: { id: string; name: string; accountLeadId: string | null; brands?: unknown }[]): RecoOwner {
  const b = norm(brand);
  const p = privates.find((x) => norm(x.label) === b || (!!x.prefix && norm(x.prefix) === b));
  if (p) return { kind: 'private', slug: p.slug, label: p.label };
  const names = (c: { name: string; brands?: unknown }) => [c.name, ...(Array.isArray(c.brands) ? c.brands.map((x) => String((x as { name?: unknown })?.name ?? '')) : [])].map(norm).filter(Boolean);
  const c = clients.find((x) => names(x).includes(b));
  return c ? { kind: 'client', clientId: c.id, label: c.name, accountLeadId: c.accountLeadId } : { kind: 'none', label: brand };
}

/**
 * May this person see this reconciliation? A private brand's: only the people its page names, and never while an
 * admin is looking at Desk as someone else. A client's: everyone who sees every client, and its account lead.
 * A file that matches no client: admins only, until the client is named the same way in Desk.
 */
export function mayOpenReco(owner: RecoOwner, who: { id: string; isAdmin: boolean; seesAll: boolean; viewingAs: boolean; privateSlugs: string[] }): boolean {
  if (owner.kind === 'private') return !who.viewingAs && who.privateSlugs.includes(owner.slug);
  if (owner.kind === 'client') return who.seesAll || owner.accountLeadId === who.id;
  return who.isAdmin && !who.viewingAs;
}
