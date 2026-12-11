/** Finds a brand's logo among the clients': by client id, else by name ("boAt KSA" -> boAt, "Double Horse India" -> Double Horse). */
export interface LogoClient { id: string; name: string; logoUrl: string | null }
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function logoFor(clients: LogoClient[], brand: { clientId?: string | null; name: string }): string | null {
  if (brand.clientId) { const c = clients.find((x) => x.id === brand.clientId); if (c?.logoUrl) return c.logoUrl; }
  const b = key(brand.name);
  if (!b) return null;
  const exact = clients.find((c) => key(c.name) === b);
  if (exact?.logoUrl) return exact.logoUrl;
  // The longest client name the brand name starts with (or that starts with the brand name), at least 3 letters.
  const hits = clients.filter((c) => { const k = key(c.name); return k.length >= 3 && (b.startsWith(k) || k.startsWith(b)); }).sort((x, y) => key(y.name).length - key(x.name).length);
  return hits[0]?.logoUrl ?? null;
}
