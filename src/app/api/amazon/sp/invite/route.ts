import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { siteOrigin } from '@/lib/meta/oauthSite';
import { marketplaceFor, spCredentials } from '@/lib/amazon/sp/config';
import { INVITE_DAYS, inviteUrl, makeInvite } from '@/lib/amazon/sp/oauth';

// ── POST { clientId, country } - the link to send to a client so it can authorise Backbone on Amazon (admin) ──
// The link is signed, names the client and the store, and works for 7 days. Nothing is stored until the brand uses it.

export async function POST(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  try {
    if (!spCredentials()) return NextResponse.json({ error: 'Add the Amazon seller app keys in Vercel first.' }, { status: 400 });
    const body = await req.json().catch(() => ({})) as { clientId?: unknown; country?: unknown };
    const marketplace = marketplaceFor(typeof body.country === 'string' ? body.country : null);
    if (typeof body.clientId !== 'string' || !body.clientId || !marketplace) return NextResponse.json({ error: 'Choose a client and a store.' }, { status: 400 });
    const client = await prisma.client.findUnique({ where: { id: body.clientId }, select: { id: true, name: true } });
    if (!client) return NextResponse.json({ error: 'Client not found.' }, { status: 404 });
    const url = inviteUrl(siteOrigin(req), makeInvite({ clientId: client.id, country: marketplace.country, invitedById: user.id }));
    return NextResponse.json({ data: { url, clientName: client.name, store: marketplace.label, validDays: INVITE_DAYS } });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
