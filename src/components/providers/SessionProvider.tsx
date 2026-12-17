'use client';

import { SessionProvider as NextAuthSessionProvider } from 'next-auth/react';
import { SessionKeeper } from './SessionKeeper';

export function SessionProvider({ children }: { children: React.ReactNode }) {
  return <NextAuthSessionProvider><SessionKeeper />{children}</NextAuthSessionProvider>;
}
