import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { safeEqual } from '@/lib/meta/crypto';
import { createAuditLog } from '@/lib/audit';
import { DriveError, dropDriveToken, ensureFolder } from '@/lib/google/drive';
import { clearLink, forgetCachedLink, saveLink } from '@/lib/google/driveLink';
import { exchangeCode, oauthClient } from '@/lib/google/driveOAuth';

const STATE_COOKIE = 'di-drive-state';
// Kept as the old portal name on purpose: renaming it would make a new Drive folder and lose the existing ones.
const ROOT_NAME = 'Backbone Dungeon';

/** Google sends the admin back here with a one-time code. We swap it for lasting access and make the folders. */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const back = (msg?: string) => {
    const res = NextResponse.redirect(new URL(msg ? `/settings?tab=integrations&driveError=${encodeURIComponent(msg)}` : '/settings?tab=integrations&drive=connected', origin));
    res.cookies.set({ name: STATE_COOKIE, value: '', path: '/api/admin/google', maxAge: 0 });
    return res;
  };

  const { user, error } = await requireAdmin();
  if (error) return error;

  const sp = req.nextUrl.searchParams;
  if (sp.get('error')) return back(sp.get('error') === 'access_denied' ? 'You did not approve the connection, so nothing was changed.' : `Google said: ${sp.get('error')}`);

  const expected = req.cookies.get(STATE_COOKIE)?.value;
  const state = sp.get('state');
  if (!expected || !state || !safeEqual(expected, state)) return back('That sign-in was not started from this page or has expired. Press "Connect Google Drive" again.');
  const code = sp.get('code');
  const client = oauthClient();
  if (!code || !client) return back('Google did not send back what was needed. Please try again.');

  try {
    const { refreshToken, email } = await exchangeCode(client, code, `${origin}/api/admin/google/callback`);
    await saveLink({ refreshToken, email, folders: { payslips: '', backups: '', finance: '' } });
    dropDriveToken();
    try {
      const root = await ensureFolder('root', ROOT_NAME);
      const [payslips, backups, finance] = await Promise.all(['Payslips', 'Backups', 'Finance'].map((n) => ensureFolder(root, n)));
      await saveLink({ refreshToken, email, folders: { payslips, backups, finance } });
    } catch (e) {
      await clearLink();
      dropDriveToken();
      throw e;
    }
    forgetCachedLink();
    await createAuditLog(user.id, 'DRIVE_CONNECTED', 'drive', 'GoogleDrive', { Account: { before: null, after: email ?? 'connected' } });
    return back();
  } catch (e) {
    console.error('google drive connect failed', e);
    return back(e instanceof DriveError ? e.message : 'Could not finish connecting Google Drive. Please try again.');
  }
}
