/** "Reconciliations": the workbooks on Drive this person may see, and one of them in full (rules in recoList.ts). */
import { prisma } from '@/lib/prisma';
import type { AuthenticatedUser } from '@/lib/requireAuth';
import { seesEveryClient } from '@/lib/clientPortal/preview';
import { MARKET, PRIVATE_PATH, isPrivateBrand, privatePagesFor } from '@/lib/marketDashboard';
import { brandPrefix } from '@/lib/brandPrices';
import { readReco, type Reco } from '@/lib/brandReco';
import { recoBook, recoFiles } from '@/lib/commandCentreDrive';
import { mayOpenReco, recoName, recoOwner, type RecoOwner } from '@/lib/recoList';

export interface RecoRow { id: string; brand: string; platform: string; period: string; saved: string; isPrivate: boolean; matched: boolean; href: string; tiles: { label: string; value: number }[]; invoices: number | null; exceptions: number | null; error?: string }
interface Mine { id: string; name: string; modifiedTime: string; platform: string; period: string; owner: RecoOwner }

// a workbook is read once per saved copy; the list opens without reading every file again
const books = new Map<string, { at: string; reco: Reco | null }>();
async function recoOf(f: Mine): Promise<Reco | null> {
  const hit = books.get(f.id);
  if (hit && hit.at === f.modifiedTime) return hit.reco;
  const reco = readReco(f.platform, await recoBook(f));
  books.set(f.id, { at: f.modifiedTime, reco });
  return reco;
}

/** The reconciliation files this person may see, newest first. */
async function mine(user: AuthenticatedUser): Promise<Mine[]> {
  const files = await recoFiles();
  if (!files.length) return [];
  const privates = Object.keys(MARKET).filter((slug) => isPrivateBrand(slug) && !!MARKET[slug].onlyFor).map((slug) => ({ slug, label: MARKET[slug].label, prefix: brandPrefix(slug)?.replace(/_$/, '') ?? null }));
  const clients = await prisma.client.findMany({ select: { id: true, name: true, accountLeadId: true, brands: true } });
  const who = { id: user.id, isAdmin: user.role === 'ADMIN', seesAll: seesEveryClient(user), viewingAs: !!user.viewingAs, privateSlugs: user.viewingAs ? [] : privatePagesFor(user.id).map((p) => p.slug) };
  const out: Mine[] = [];
  for (const f of files) {
    const n = recoName(f.name); if (!n) continue;
    const owner = recoOwner(n.brand, privates, clients);
    if (mayOpenReco(owner, who)) out.push({ ...f, platform: n.platform, period: n.period, owner });
  }
  return out.sort((a, b) => a.owner.label.localeCompare(b.owner.label) || a.platform.localeCompare(b.platform) || b.modifiedTime.localeCompare(a.modifiedTime));
}

export async function recoRows(user: AuthenticatedUser): Promise<RecoRow[]> {
  const list = await mine(user), rows: RecoRow[] = [];
  for (const f of list) {
    const base = { id: f.id, brand: f.owner.label, platform: f.platform, period: f.period, saved: f.modifiedTime, isPrivate: f.owner.kind === 'private', matched: f.owner.kind !== 'none', href: `/api/reconciliations/${encodeURIComponent(f.id)}` };
    try {
      const r = await recoOf(f), table = (key: string) => r?.tables.find((t) => t.key === key)?.rows.length ?? null;
      rows.push(r ? { ...base, tiles: r.tiles.map(({ label, value }) => ({ label, value })), invoices: table('inv'), exceptions: table('exc') }
        : { ...base, tiles: [], invoices: null, exceptions: null, error: 'This file is not in the reconciliation layout.' });
    } catch (e) {
      console.error('reconciliation file', f.name, (e as Error).message);
      rows.push({ ...base, tiles: [], invoices: null, exceptions: null, error: 'Could not read this file just now.' });
    }
  }
  return rows;
}

/** One workbook in full, if this person may see it. Null for a file that is not theirs, as for one that does not exist. */
export async function recoFor(user: AuthenticatedUser, id: string): Promise<{ label: string; logo: string | null; reco: Reco | null; dashboard: string | null } | null> {
  const f = (await mine(user)).find((x) => x.id === id);
  if (!f) return null;
  const slug = f.owner.kind === 'private' ? f.owner.slug : null;
  return { label: f.owner.label, logo: slug ? MARKET[slug].logo ?? null : null, reco: await recoOf(f), dashboard: slug ? `${PRIVATE_PATH}${encodeURIComponent(slug)}` : null };
}
