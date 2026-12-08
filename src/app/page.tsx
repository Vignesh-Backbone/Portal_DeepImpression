import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { landsOnBrands } from '@/lib/commandCentreAccess';

/**
 * Root page: signed-in people go to their home page, everyone else to the login page. A KAM's home page is
 * "My Brands"; everyone else's is the dashboard.
 *
 * redirect() works by throwing, so it must stay OUTSIDE the try/catch. Inside it, the catch swallowed the move to the
 * dashboard and everyone was sent back to /login: people who opened the bare address had to sign in twice.
 */
export default async function RootPage() {
  let signedIn = false, brands = false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const session = await auth() as any;
    signedIn = !!session?.user?.id;
    if (signedIn) brands = await landsOnBrands({ id: session.user.id, role: session.user.role }).catch(() => false);
  } catch {
    // could not read the session: treat as signed out
  }
  redirect(!signedIn ? '/login' : brands ? '/my-brands' : '/dashboard');
}
