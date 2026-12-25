import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { hashPassword } from '@/lib/passwordUtils';
import { recordSuccess } from '@/lib/loginThrottle';

/**
 * "Forgot password" by email link.
 *  - The link carries a random 256-bit token. Only its SHA-256 hash is stored (as the row id), so a copy of the
 *    database cannot be used to reset anyone's password.
 *  - A link works once and expires after 30 minutes. Asking again cancels the earlier link.
 *  - The answer to "send me a link" is the same whether or not the email has an account.
 */
export const RESET_TTL_MS = 30 * 60_000;
export const MAX_PER_USER_PER_HOUR = 3;
export const MAX_PER_IP_PER_HOUR = 10;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

export interface ResetRequest { token: string; user: { id: string; name: string; email: string } }

/** A new account an admin has invited: it has no password yet, and its owner sets the first one through the emailed link. */
export const INVITED = 'INVITE';

/**
 * Makes a link for this email if it belongs to an active account that has a password or has been invited, and the
 * limits allow it. An account with no password that was not invited (login switched off) gets no link.
 */
export async function requestReset(rawEmail: string, ip: string | null, now = new Date()): Promise<ResetRequest | null> {
  const email = rawEmail.trim().toLowerCase();
  const staff = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true, email: true, isActive: true, passwordHash: true, hashedPassword: true, passwordSetBy: true } });
  // A client login (its own table) can ask for a link too: an active one always may, since it only ever exists by invitation.
  const client = staff ? null : await prisma.clientUser.findUnique({ where: { email }, select: { id: true, name: true, email: true, isActive: true } });
  if (staff && (!staff.isActive || !((staff.passwordHash ?? staff.hashedPassword) || staff.passwordSetBy === INVITED))) return null;
  if (!staff && !client?.isActive) return null;
  const user = (staff ?? client)!;

  const since = new Date(now.getTime() - 3600_000);
  const [byUser, byIp] = await Promise.all([
    prisma.passwordResetToken.count({ where: { userId: user.id, createdAt: { gte: since } } }),
    ip ? prisma.passwordResetToken.count({ where: { ip, createdAt: { gte: since } } }) : Promise.resolve(0),
  ]);
  if (byUser >= MAX_PER_USER_PER_HOUR || byIp >= MAX_PER_IP_PER_HOUR) return null;

  // an earlier unused link stops working
  await prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: { isSet: false } }, data: { usedAt: now } });

  const token = newToken();
  await prisma.passwordResetToken.create({ data: { id: hashToken(token), userId: user.id, ip, expiresAt: new Date(now.getTime() + RESET_TTL_MS) } });
  return { token, user: { id: user.id, name: user.name, email: user.email } };
}

export type ResetCheck = { ok: true; userId: string } | { ok: false };

/** Is this link still good? (Does not use it up.) */
export async function checkToken(token: string, now = new Date()): Promise<ResetCheck> {
  if (!token || token.length < 20 || token.length > 200) return { ok: false };
  const row = await prisma.passwordResetToken.findUnique({ where: { id: hashToken(token) } });
  if (!row || row.usedAt || row.expiresAt.getTime() <= now.getTime()) return { ok: false };
  return { ok: true, userId: row.userId };
}

/**
 * Sets the new password and uses the link up. The link is claimed first (only one request can claim it), so two
 * clicks at once cannot both succeed. Also clears any sign-in lockout and cancels the person's other links.
 */
export async function completeReset(token: string, newPassword: string, now = new Date()): Promise<{ ok: true; userId: string; name: string; email: string; client?: boolean } | { ok: false }> {
  const check = await checkToken(token, now);
  if (!check.ok) return { ok: false };

  const claimed = await prisma.passwordResetToken.updateMany({
    where: { id: hashToken(token), usedAt: { isSet: false }, expiresAt: { gt: now } },
    data:  { usedAt: now },
  });
  if (claimed.count !== 1) return { ok: false };

  const hash = await hashPassword(newPassword);
  const clientLogin = await prisma.clientUser.findUnique({ where: { id: check.userId }, select: { id: true, isActive: true } });
  if (clientLogin) {
    if (!clientLogin.isActive) return { ok: false };
    const cu = await prisma.clientUser.update({ where: { id: clientLogin.id }, data: { passwordHash: hash }, select: { id: true, name: true, email: true } });
    await prisma.passwordResetToken.updateMany({ where: { userId: cu.id, usedAt: { isSet: false } }, data: { usedAt: now } });
    await recordSuccess(cu.email);
    return { ok: true, userId: cu.id, name: cu.name, email: cu.email, client: true };
  }
  const user = await prisma.user.update({
    where: { id: check.userId },
    data: { passwordHash: hash, hashedPassword: hash, mustChangePasswordOnLogin: false, passwordChangedAt: now, passwordSetBy: 'SELF', tempPassword: null },
    select: { id: true, name: true, email: true },
  });
  await prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: { isSet: false } }, data: { usedAt: now } });
  await recordSuccess(user.email);
  return { ok: true, userId: user.id, name: user.name, email: user.email };
}

/** How long the first "set your password" link sent to a new client login stays good. */
export const CLIENT_INVITE_TTL_MS = 72 * 3600_000;

/**
 * A one-time link for a client login to choose its first password. Any earlier unused link stops working, unless
 * `keepEarlier` (the copied link: the one already emailed must go on working). Choosing a password cancels them all.
 */
export async function clientInviteToken(clientUserId: string, now = new Date(), keepEarlier = false): Promise<string> {
  if (!keepEarlier) await prisma.passwordResetToken.updateMany({ where: { userId: clientUserId, usedAt: { isSet: false } }, data: { usedAt: now } });
  const token = newToken();
  await prisma.passwordResetToken.create({ data: { id: hashToken(token), userId: clientUserId, ip: null, expiresAt: new Date(now.getTime() + CLIENT_INVITE_TTL_MS) } });
  return token;
}
