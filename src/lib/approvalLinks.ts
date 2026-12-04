import { createHash, randomBytes } from 'crypto';
import { prisma } from '@/lib/prisma';
import { siteUrl } from '@/lib/env';

/**
 * Client approval links: a one-time page a client opens without signing in to approve a deliverable or ask
 * for changes. The token is 256 random bits; only its SHA-256 hash is stored, so a database leak can't be
 * turned back into working links. A link stops working once used, revoked or expired.
 */

export const LINK_DAYS_DEFAULT = 14;

export const portalBase = siteUrl;

export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export const approvalUrl = (token: string) => `${portalBase()}/approve/${token}`;

export type LinkState = 'OPEN' | 'APPROVED' | 'CHANGES' | 'EXPIRED' | 'REVOKED';

export function linkState(l: { decision: string | null; revokedAt: Date | null; expiresAt: Date }, now = new Date()): LinkState {
  if (l.decision === 'APPROVED') return 'APPROVED';
  if (l.decision === 'CHANGES') return 'CHANGES';
  if (l.revokedAt) return 'REVOKED';
  if (l.expiresAt < now) return 'EXPIRED';
  return 'OPEN';
}

/** Looks a token up (by hash). Returns the link and its task, or null when it doesn't exist. */
export async function findByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{30,60}$/.test(token)) return null;
  const link = await prisma.clientApprovalLink.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!link) return null;
  const task = await prisma.task.findUnique({
    where:  { id: link.taskId },
    select: {
      id: true, title: true, humanId: true, description: true, status: true, deletedAt: true,
      deliverableLinks: true, deliverableVersion: true, assigneeId: true, reporterId: true,
      actualMinutes: true, focusMinutes: true,
      client: { select: { name: true, logoUrl: true } },
    },
  });
  if (!task || task.deletedAt) return null;
  return { link, task };
}

/** Tiptap JSON for a plain-text comment. */
export function textDoc(text: string) {
  return {
    type: 'doc',
    content: text.split(/\n+/).filter(Boolean).map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })),
  };
}
