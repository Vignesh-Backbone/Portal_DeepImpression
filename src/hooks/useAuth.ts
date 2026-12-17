import { useSession } from 'next-auth/react';
import type { Role } from '@prisma/client';
import { useViewAsStore } from '@/store/useViewAsStore';

// The last signed-in person this tab saw. next-auth drops the session to "signed out" when one background
// refresh of /api/auth/session fails (a network blip, a slow cold start), and does not ask again on its own:
// the sidebar then lost Team Tasks and every admin link until a reload. SessionKeeper asks the server again;
// until it answers, the page keeps showing the person it had. A real sign-out clears this (forgetSignedInUser).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let lastUser: any = null;
export const forgetSignedInUser = () => { lastUser = null; };

export function useAuth() {
  const { data: session, status } = useSession();
  const target = useViewAsStore((s) => s.target);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const liveUser = (session as any)?.user;
  if (liveUser) lastUser = liveUser;
  const sessionUser = liveUser ?? (status === 'unauthenticated' ? lastUser : null);

  const realRole = (sessionUser?.role as Role | undefined) ?? null;
  // An Admin previewing the portal as someone else sees that person's profile, role and data.
  const previewing = !!target && realRole === 'ADMIN';
  const user = sessionUser ? (previewing ? { ...sessionUser, ...target } : sessionUser) : null;
  const role = (user?.role as Role | undefined) ?? null;

  return {
    user,
    role,
    isLoading:       status === 'loading',
    isAuthenticated: status === 'authenticated' || !!sessionUser,
    isAdmin:         role === 'ADMIN',
    /** The signed-in person's real role, ignoring any preview - use for the preview controls themselves. */
    realIsAdmin:     realRole === 'ADMIN',
    isPreviewing:    previewing,
  };
}

/** Effective role string for components that only had the raw session (reports pages). */
export function useEffectiveRole(): string | undefined {
  return useAuth().role ?? undefined;
}
