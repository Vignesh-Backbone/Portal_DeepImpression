import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { CLIENT_INVITE_TTL_MS, clientInviteToken } from '@/lib/passwordReset';
import { sendEmail, FROM_HEADER } from '@/lib/mailer';
import { clientInviteEmailHtml, clientInviteEmailSubject } from '@/lib/emails/clientInvite';
import { clientInviteMessage } from '@/lib/clientPortal/inviteMessage';
import { loginOwner } from '@/lib/clientPortal/owner';

/** Emails a client login its one-time link to choose a password. Throws with a plain message if the email could not be sent. */
export async function sendClientInvite(clientUserId: string, req: NextRequest): Promise<void> {
  const cu = await prisma.clientUser.findUnique({ where: { id: clientUserId }, select: { id: true, name: true, email: true, clientId: true } });
  if (!cu) throw new Error('Client login not found.');
  const client = await loginOwner(cu.clientId); // a client, or a private brand (HAMMER)
  const base = (process.env.NEXTAUTH_URL ?? new URL(req.url).origin).replace(/\/$/, '');
  const token = await clientInviteToken(cu.id);
  try {
    await sendEmail({
      from: FROM_HEADER, to: cu.email, subject: clientInviteEmailSubject(client?.name ?? ''),
      html: clientInviteEmailHtml({ name: cu.name, clientName: client?.name ?? '', link: `${base}/reset-password?token=${encodeURIComponent(token)}`, loginUrl: `${base}/login`, hours: CLIENT_INVITE_TTL_MS / 3600_000 }),
    });
  } catch (e) {
    console.error('client invite email failed', (e as Error).message);
    throw new Error('The login was saved, but the invite email could not be sent. Try "Send invite" again.');
  }
  await prisma.clientUser.update({ where: { id: cu.id }, data: { invitedAt: new Date() } });
}

/**
 * The same invite as text to paste into WhatsApp or an email: a fresh one-time link plus how to sign in. The link
 * already emailed keeps working. Only for a login that has not chosen a password yet.
 */
export async function copyClientInvite(clientUserId: string, req: NextRequest): Promise<string> {
  const cu = await prisma.clientUser.findUnique({ where: { id: clientUserId }, select: { id: true, name: true, email: true, clientId: true } });
  if (!cu) throw new Error('Client login not found.');
  const client = await loginOwner(cu.clientId); // a client, or a private brand (HAMMER)
  const base = (process.env.NEXTAUTH_URL ?? new URL(req.url).origin).replace(/\/$/, '');
  const token = await clientInviteToken(cu.id, new Date(), true);
  return clientInviteMessage({ name: cu.name, clientName: client?.name ?? '', email: cu.email, link: `${base}/reset-password?token=${encodeURIComponent(token)}`, loginUrl: `${base}/login`, hours: CLIENT_INVITE_TTL_MS / 3600_000 });
}
