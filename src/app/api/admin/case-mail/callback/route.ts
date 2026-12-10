import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { safeEqual } from '@/lib/meta/crypto';
import { GmailError, exchangeGmailCode, gmailClient } from '@/lib/google/gmail';

const STATE_COOKIE = 'di-casemail-state';

/** Google sends the admin back here; the portal keeps read-only access to the case mailbox. */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const back = (msg?: string) => {
    const res = NextResponse.redirect(new URL(msg ? `/cases?mailError=${encodeURIComponent(msg)}` : '/cases?mail=connected', origin));
    res.cookies.set({ name: STATE_COOKIE, value: '', path: '/api/admin/case-mail', maxAge: 0 });
    return res;
  };
  const { error } = await requireAdmin();
  if (error) return error;
  const sp = req.nextUrl.searchParams;
  if (sp.get('error')) return back(sp.get('error') === 'access_denied' ? 'You did not approve it, so nothing changed.' : `Google said: ${sp.get('error')}`);
  const expected = req.cookies.get(STATE_COOKIE)?.value, state = sp.get('state');
  if (!expected || !state || !safeEqual(expected, state)) return back('That sign-in expired. Press "Connect the mailbox" again.');
  const code = sp.get('code'), client = gmailClient();
  if (!code || !client) return back('Google did not send back what was needed. Please try again.');
  try { await exchangeGmailCode(client, code, `${origin}/api/admin/case-mail/callback`); return back(); }
  catch (e) { console.error('case mail connect failed', e); return back(e instanceof GmailError ? e.message : 'Could not connect the mailbox. Please try again.'); }
}
