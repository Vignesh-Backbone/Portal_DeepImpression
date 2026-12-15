import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { AmazonApiError, listProfiles } from '@/lib/amazon/api';
import { checkWriteAccess, profileToFields } from '@/lib/amazon/accounts';
import { amazonScopeOf, canSeeClient } from '@/lib/amazon/access';
import { getAccessToken } from '@/lib/amazon/connection';
import { isRegion } from '@/lib/amazon/regions';
import { queueManual, runWorker } from '@/lib/amazon/reportJobs';

export const maxDuration = 60;

const schema = z.object({ checkWrite: z.boolean().optional(), days: z.number().int().min(1).max(90).optional() });

// ── POST - refresh one account now ────────────────────────────────────────────
// Re-reads the account's details from Amazon. days:N also queues the reports for the last N days (admins up to 90,
// others up to 7). Every sync also runs the report worker once (submit queued reports, save finished ones), so
// calling it again ~15 minutes later collects them; otherwise the six daily worker runs do. checkWrite:true (admins only) tests whether Desk may change it.
// Allowed for admins and for anyone who may see the account's client.

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const account = await prisma.amazonAdAccount.findUnique({ where: { id } });
  const isAdmin = user.role === 'ADMIN';
  if (!account || (!isAdmin && !(account.isEnabled && canSeeClient(await amazonScopeOf(user), account.clientId)))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  if (parsed.data.checkWrite && !isAdmin) return NextResponse.json({ error: 'Only an admin can run the write-access check.' }, { status: 403 });
  if (parsed.data.days && !isAdmin && parsed.data.days > 7) return NextResponse.json({ error: 'Pulls longer than 7 days are for admins.' }, { status: 403 });
  if (parsed.data.days && !account.isEnabled) return NextResponse.json({ error: 'Switch tracking on for this account first.' }, { status: 409 });

  try {
    const { accessToken, clientId } = await getAccessToken(account.connectionId);
    const profiles = await listProfiles(account.apiHost, accessToken, clientId);
    const p = profiles.find((x) => String(x.profileId) === account.profileId);
    if (!p) {
      const msg = 'Amazon no longer lists this account for our login (access removed or account closed).';
      await prisma.amazonAdAccount.update({ where: { id }, data: { lastSyncError: msg } });
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    const region = isRegion(account.region) ? account.region : 'EU';
    const fields = profileToFields(p, region, account.apiHost);
    await prisma.amazonAdAccount.update({ where: { id }, data: { ...fields, lastSeenAt: new Date(), lastSyncError: null } });
    const write = parsed.data.checkWrite ? await checkWriteAccess(account) : null;
    const queued = parsed.data.days ? await queueManual({ ...account, timezone: fields.timezone }, parsed.data.days) : 0;
    const worker = await runWorker(25_000).catch((e) => ({ error: (e as Error).message }));
    return NextResponse.json({ data: {
      id, name: fields.name, refreshed: true, write, queued, worker,
      note: queued ? 'Reports queued and sent to Amazon (1-15 minutes each). Sync again in about 15 minutes to collect them, or the next daily run (09:30-16:30 IST) will.' : undefined,
    } });
  } catch (e) {
    if (e instanceof AmazonApiError) {
      await prisma.amazonAdAccount.update({ where: { id }, data: { lastSyncError: e.message.slice(0, 300) } }).catch(() => {});
      return NextResponse.json({ error: e.message, code: e.code ?? 'AMAZON' }, { status: 502 });
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
