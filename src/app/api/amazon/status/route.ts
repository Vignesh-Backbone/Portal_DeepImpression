import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { siteOrigin } from '@/lib/meta/oauthSite';
import { connectionSummary } from '@/lib/amazon/connection';
import { lwaCredentials, redirectUriFor, scopesFromEnv } from '@/lib/amazon/lwa';

// ── GET - is Amazon Ads connected, until when, and what does the setup still need? (admin) ──

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  try {
    const [connection, accounts] = await Promise.all([
      connectionSummary(),
      prisma.amazonAdAccount.findMany({ select: { isEnabled: true, clientId: true, canWrite: true, lastSyncError: true } }),
    ]);
    return NextResponse.json({
      data: {
        connection,
        app: { configured: lwaCredentials() !== null, redirectUri: redirectUriFor(siteOrigin(req)), scopes: scopesFromEnv() },
        accounts: {
          total: accounts.length,
          enabled: accounts.filter((a) => a.isEnabled).length,
          mapped: accounts.filter((a) => a.isEnabled && a.clientId).length,
          readOnly: accounts.filter((a) => a.canWrite === false).length,
          errors: accounts.filter((a) => a.isEnabled && a.lastSyncError).length,
        },
      },
    });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
