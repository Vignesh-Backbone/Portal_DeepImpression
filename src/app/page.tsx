import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';

/**
 * Root page: signed-in people go to the dashboard, everyone else to the login page.
 *
 * redirect() works by throwing, so it must stay OUTSIDE the try/catch. Inside it, the catch swallowed the move to the
 * dashboard and everyone was sent back to /login: people who opened the bare address had to sign in twice.
 */
export default async function RootPage() {
  let signedIn = false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const session = await auth() as any;
    signedIn = !!session?.user?.id;
  } catch {
    // could not read the session: treat as signed out
  }
  redirect(signedIn ? '/dashboard' : '/login');
}
