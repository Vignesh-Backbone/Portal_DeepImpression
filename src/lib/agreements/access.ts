/**
 * Who may open Agreements: the owners (src/lib/owners.ts) always, plus the emails they add on the Agreements page.
 * Being an admin is not enough. API tokens never get in (agreements hold client and bank details).
 */
import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { OWNER_EMAILS, isOwnerEmail } from '@/lib/owners';

export const AGREEMENTS_OWNER = 'vineethayyappan@backboneindia.com';

const norm = (e: string) => e.trim().toLowerCase();

export function cleanEmails(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const v of list) if (typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())) out.add(norm(v));
  for (const o of OWNER_EMAILS) out.delete(o);
  return [...out].slice(0, 20);
}

export async function agreementEmails(): Promise<string[]> {
  const s = await prisma.companySettings.findUnique({ where: { id: 'singleton' }, select: { agreementEmails: true } });
  return cleanEmails(s?.agreementEmails ?? []);
}

export const mayOpen = (email: string | null | undefined, list: string[]) =>
  !!email && (isOwnerEmail(email) || list.includes(norm(email)));

export interface AgreementUser { id: string; name: string; email: string; isOwner: boolean }

/** Guard for every Agreements route. Uses the person being previewed under "View as", so a preview never widens access. */
export async function requireAgreements(): Promise<{ user: AgreementUser; error: null } | { user: null; error: NextResponse }> {
  const deny = (msg = 'You do not have access to Agreements.') => ({ user: null, error: NextResponse.json({ error: msg }, { status: 403 }) } as const);
  if ((await headers()).get('authorization')) return deny('Not available with an API token.');
  const a = await requireAuth();
  if (a.error) return { user: null, error: a.error };
  const row = await prisma.user.findUnique({ where: { id: a.user.id }, select: { email: true, isActive: true, name: true } });
  if (!row?.isActive) return deny();
  if (!mayOpen(row.email, await agreementEmails())) return deny();
  return { user: { id: a.user.id, name: row.name, email: norm(row.email), isOwner: isOwnerEmail(row.email) }, error: null };
}
