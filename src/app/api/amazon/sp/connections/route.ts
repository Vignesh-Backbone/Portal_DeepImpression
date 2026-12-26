import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { siteOrigin } from '@/lib/meta/oauthSite';
import { missingSpEnv, SP_MARKETPLACES, spCredentials } from '@/lib/amazon/sp/config';
import { listSellerConnections } from '@/lib/amazon/sp/connection';
import { spLoginUri, spRedirectUri } from '@/lib/amazon/sp/oauth';

// ── GET - the seller accounts brands have authorised, and what the setup still needs (admin) ──

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  try {
    const origin = siteOrigin(req);
    const app = spCredentials();
    return NextResponse.json({
      data: {
        app: { configured: !!app, draft: !!app?.draft, missing: missingSpEnv(), loginUri: spLoginUri(origin), redirectUri: spRedirectUri(origin) },
        stores: SP_MARKETPLACES.map((m) => ({ country: m.country, label: m.label })),
        connections: await listSellerConnections(),
      },
    });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
