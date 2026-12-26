import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { auth } from '@/lib/auth.config';

// Old password-reset paths that never existed here stay blocked; /forgot-password and /reset-password are the real, public pages.
const BLOCKED_PATHS = ['/auth/forgot-password', '/auth/reset-password'];

// While an Admin is previewing the portal as someone else ("View as"), nothing may be
// changed. These are the only writes still allowed: leaving the preview and everything under /api/auth (signing in and
// out). Signing in must never be blocked: the preview cookie can outlive the session and stay in the browser, and
// it would otherwise refuse the sign-in form with no message at all.
const VIEW_AS_COOKIE = 'di-view-as';
const VIEW_AS_WRITE_OK = ['/api/view-as', '/api/auth'];

export default auth((req: NextRequest & { auth: unknown }) => {
  const { pathname } = req.nextUrl;

  // Hard-block any password reset paths regardless of auth state
  if (BLOCKED_PATHS.some((p) => pathname.startsWith(p))) {
    return NextResponse.redirect(new URL('/login', req.url));
  }

  // Page requests need a signed-in person: anyone else is sent to the login page. (Data requests under /api
  // check the person themselves, and these few pages are public on purpose.)
  const publicPage = pathname === '/login' || pathname === '/forgot-password' || pathname === '/reset-password' || pathname.startsWith('/reports/shared/') || pathname.startsWith('/.well-known/')
    // the app shell (install + alerts) and the client approval pages are public on purpose
    || pathname === '/sw.js' || pathname === '/offline.html' || pathname === '/manifest.webmanifest' || pathname.startsWith('/icons/')
    || pathname.startsWith('/approve/')
    // a brand's private report link: it has its own password, never a Desk sign-in
    || pathname.startsWith('/r/')
    // a brand authorising Backbone on Amazon: opened from an invite link, with or without a Desk or client login
    || pathname.startsWith('/api/amazon/sp/oauth/');
  // A client login may open the client side and nothing else. (Staff APIs would refuse it anyway: they look the
  // person up in the staff table. This just sends the browser to the right place.)
  const isClient = !!(req.auth as { client?: { id?: string } } | null)?.client?.id;
  if (isClient) {
    const own = pathname === '/client' || pathname.startsWith('/client/') || pathname.startsWith('/api/client/') || pathname.startsWith('/api/auth/');
    const open = publicPage && pathname !== '/login';
    if (!own && !open) {
      return pathname.startsWith('/api/')
        ? NextResponse.json({ error: 'This is not part of the client portal.' }, { status: 403 })
        : NextResponse.redirect(new URL('/client', req.url));
    }
    return;
  }
  const signedIn = !!(req.auth as { user?: { id?: string } } | null)?.user?.id;
  if (!pathname.startsWith('/api/') && !publicPage && !signedIn) {
    const to = new URL('/login', req.url);
    to.searchParams.set('callbackUrl', pathname + req.nextUrl.search);
    return NextResponse.redirect(to);
  }

  // A fresh sign-in starts in the person's own view: drop any preview cookie left over from an earlier visit.
  if (pathname === '/api/auth/callback/credentials' && req.method === 'POST' && req.cookies.get(VIEW_AS_COOKIE)?.value) {
    const res = NextResponse.next();
    res.cookies.set({ name: VIEW_AS_COOKIE, value: '', path: '/', maxAge: 0 });
    return res;
  }

  if (
    pathname.startsWith('/api/') &&
    !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
    req.cookies.get(VIEW_AS_COOKIE)?.value &&
    !req.headers.get('authorization') && // API tokens (MCP) never carry the preview cookie anyway
    !VIEW_AS_WRITE_OK.some((p) => pathname === p || pathname.startsWith(p + '/'))
  ) {
    return NextResponse.json(
      { error: 'You are previewing as another person, which is read-only. Switch back to your own view to make changes.' },
      { status: 403 },
    );
  }
});

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
