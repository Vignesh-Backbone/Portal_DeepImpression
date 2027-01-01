/** Whose logins these are: a client, or a private brand that has no client record (see nonClients.ts). */
import { prisma } from '@/lib/prisma';
import { MARKET } from '@/lib/marketDashboard';
import { brandOfLoginId, isBrandLoginId } from '@/lib/nonClients';

export async function loginOwner(id: string): Promise<{ id: string; name: string } | null> {
  const brand = brandOfLoginId(id);
  if (brand) return { id, name: MARKET[brand].label };
  if (isBrandLoginId(id)) return null;
  return prisma.client.findUnique({ where: { id }, select: { id: true, name: true } });
}
