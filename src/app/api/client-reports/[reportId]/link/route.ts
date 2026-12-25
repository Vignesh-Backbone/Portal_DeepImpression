import { NextRequest, NextResponse } from 'next/server';
import { clientLink, forReport, managersOnly } from '@/lib/clientReports/server';
import { LINK_STATE_LABEL, linkState } from '@/lib/clientReports/rules';
import { decryptSecret } from '@/lib/vault/crypto';

/** GET - the client's private link and how it stands. Never the password. Only an admin or the account lead. */
export async function GET(_req: NextRequest, props: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await props.params;
  const ctx = await forReport(reportId);
  if (ctx instanceof NextResponse) return ctx;
  if (!ctx.canManage) return managersOnly();
  const r = ctx.report;
  const state = linkState(r);
  return NextResponse.json({
    url: clientLink(decryptSecret(r.tokenEnc)), state, status: LINK_STATE_LABEL[state], passwordRequired: !!r.passwordHash,
    expiresAt: r.expiresAt, lastOpenedAt: r.lastOpenedAt, timesOpened: r.openCount,
    note: r.passwordHash ? 'The password is not kept in readable form. If the client does not have it, set a new one in Desk (Reports tab).' : 'This link opens without a password.',
  });
}
