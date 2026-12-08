import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import bcryptjs from 'bcryptjs';
import type { Role } from '@prisma/client';
import { clientIp, isBlocked, recordFailure, recordSuccess } from '@/lib/loginThrottle';
import { keepStagingOnOwnHost } from '@/lib/env';

keepStagingOnOwnHost();

// Compared against when the email is unknown, so "no such account" takes as long as "wrong password".
const DUMMY_HASH = bcryptjs.hashSync('not-a-real-password', 10);

const credentialsSchema = z.object({
  email:    z.string().email(),
  password: z.string().min(6),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret:    process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
  trustHost: true, // required when running behind Docker/proxy

  providers: [
    Credentials({
      credentials: {
        email:    { label: 'Email',    type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, request) {
        const parsed = credentialsSchema.safeParse(credentials);
        if (!parsed.success) return null;

        const { email, password } = parsed.data;
        const ip = clientIp(request?.headers);

        // Locked out after too many wrong tries: the same plain failure as any other, so nothing is revealed.
        if (await isBlocked(email, ip)) return null;

        const user = await prisma.user.findUnique({ where: { email } });
        const hash = user?.passwordHash ?? user?.hashedPassword ?? null;

        // Unknown email, deactivated account, no password and wrong password all look exactly the same
        // from outside (same answer, same time), so nobody can use the form to find out who has an account.
        // Not a staff account: it may be a client login. Those live in their own table and sign in to /client only.
        if (!user) {
          const cu = await prisma.clientUser.findUnique({ where: { email: email.toLowerCase() } });
          const cuOk = await bcryptjs.compare(password, cu?.passwordHash ?? DUMMY_HASH);
          if (!cu || !cu.isActive || !cu.passwordHash || !cuOk) {
            await recordFailure(email, ip);
            return null;
          }
          await recordSuccess(email);
          await prisma.clientUser.update({ where: { id: cu.id }, data: { lastLoginAt: new Date() } }).catch(() => {});
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return { id: cu.id, email: cu.email, name: cu.name, kind: 'client', clientId: cu.clientId } as any;
        }

        const ok = await bcryptjs.compare(password, hash ?? DUMMY_HASH);
        if (!user.isActive || !hash || !ok) {
          await recordFailure(email, ip);
          return null;
        }
        await recordSuccess(email);

        return {
          id:                      user.id,
          email:                   user.email,
          name:                    user.name,
          role:                    user.role,
          department:              user.department,
          designation:             user.designation,
          avatarUrl:               user.avatarUrl,
          managerId:               user.managerId,
          mustChangePassword:      user.mustChangePasswordOnLogin,
        };
      },
    }),
  ],

  callbacks: {
    // ── Middleware guard — runs on every matched request ──────────────────
    authorized({ auth: session, request }) {
      const { pathname } = request.nextUrl;

      // Always allow the login page and auth API
      if (
        pathname === '/login' ||
        pathname.startsWith('/api/auth')
      ) {
        return true;
      }

      // All other routes require a valid session with a user id
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return !!(session as any)?.user?.id;
    },

    // ── JWT — attach custom fields to token ───────────────────────────────
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async jwt({ token, user, trigger, session }: { token: any; user: any; trigger?: string; session?: any }) {
      if (user?.kind === 'client') {
        // A client login carries nothing a staff page reads: no role, no department.
        return { sub: token.sub, name: user.name, email: user.email, id: user.id, kind: 'client', clientId: user.clientId, iat: token.iat, exp: token.exp, jti: token.jti };
      }
      if (user) {
        token.id                 = user.id;
        token.role               = user.role        as Role;
        token.department         = user.department  as string | null;
        token.designation        = user.designation as string | null;
        token.avatarUrl          = user.avatarUrl   as string | null;
        token.managerId          = user.managerId   as string | null;
        token.mustChangePassword = user.mustChangePassword as boolean | undefined;
      }
      // Handle client-side session.update() calls — merge patched fields into token
      if (trigger === 'update' && session) {
        if ('avatarUrl' in session) token.avatarUrl = session.avatarUrl as string | null;
      }
      return token;
    },

    // ── Session — expose custom fields to client ──────────────────────────
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async session({ session, token }: { session: any; token: any }) {
      if (token.kind === 'client') {
        // A client login never becomes `session.user`: everything built for staff checks `session.user.id`, finds
        // nothing and treats the visitor as signed out. Only the /client pages and /api/client read `session.client`.
        let ok = false;
        try {
          const cu = await prisma.clientUser.findUnique({ where: { id: token.id as string }, select: { isActive: true, clientId: true } });
          ok = !!cu?.isActive && cu.clientId === token.clientId;
        } catch (e) {
          console.error('session: could not read the client login', e);
        }
        return ok ? { expires: session.expires, client: { id: token.id, clientId: token.clientId, name: token.name ?? '', email: token.email ?? '' } } : { expires: session.expires };
      }
      if (session.user) {
        // The cookie can be days old. Look the person up so a removed, deactivated or demoted account
        // stops working at once, for every page, action and API route that calls auth().
        let live: { isActive: boolean; role: Role; department: string | null; designation: string | null; avatarUrl: string | null; managerId: string | null; moduleAccess?: string[] } | null = null;
        if (token.id) {
          try {
            live = await prisma.user.findUnique({
              where:  { id: token.id as string },
              select: { isActive: true, role: true, department: true, designation: true, avatarUrl: true, managerId: true, moduleAccess: true },
            });
          } catch (e) {
            // A database hiccup must not crash every request with an empty answer. Fall back to what the cookie says;
            // API routes check the account again themselves (requireAuth) and report a clear "try again" instead.
            console.error('session: could not read the account', e);
            live = { isActive: true, role: token.role as Role, department: token.department ?? null, designation: token.designation ?? null, avatarUrl: token.avatarUrl ?? null, managerId: token.managerId ?? null, moduleAccess: [] };
          }
        }
        if (!live || !live.isActive) return { expires: session.expires }; // treated as signed out

        session.user.id                 = token.id;
        session.user.role               = live.role as Role;
        session.user.department         = live.department;
        session.user.designation        = live.designation;
        session.user.avatarUrl          = live.avatarUrl;
        session.user.managerId          = live.managerId;
        session.user.mustChangePassword = token.mustChangePassword as boolean | undefined;
        session.user.moduleAccess       = live.moduleAccess ?? [];
      }
      return session;
    },
  },

  pages: {
    signIn: '/login',
  },
});
