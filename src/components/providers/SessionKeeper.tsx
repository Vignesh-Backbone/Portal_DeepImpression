'use client';

import { useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { forgetSignedInUser } from '@/hooks/useAuth';

const WAITS = [1_500, 5_000, 15_000, 30_000, 60_000];

/**
 * next-auth marks the person signed out when one background session refresh fails (laptop waking, a slow
 * cold start) and then never asks the server again, so links that depend on the person (Team Tasks, the admin
 * pages) vanished until a reload. When that happens after a real sign-in, ask the server again: still signed
 * in → put the session back; really signed out → go to the sign-in page.
 */
export function SessionKeeper() {
  const { status, update } = useSession();
  const hadUser = useRef(false);
  const busy = useRef(false);

  useEffect(() => {
    if (status === 'authenticated') { hadUser.current = true; return; }
    if (status !== 'unauthenticated' || !hadUser.current || busy.current) return;
    busy.current = true;
    let stop = false;
    (async () => {
      for (const wait of WAITS) {
        await new Promise((r) => setTimeout(r, wait));
        if (stop) return;
        try {
          const res = await fetch('/api/auth/session', { cache: 'no-store' });
          if (!res.ok) continue;                       // the server had a moment: try again
          const j = await res.json().catch(() => null);
          if (j?.user) { await update(); return; }     // still signed in: put the session back
          forgetSignedInUser();                        // really signed out (removed, deactivated, expired)
          window.location.href = '/login';
          return;
        } catch { /* offline: try again */ }
      }
    })().finally(() => { busy.current = false; });
    return () => { stop = true; };
  }, [status, update]);

  return null;
}
