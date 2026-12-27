import { prisma } from '@/lib/prisma';
import { hashToken } from '@/lib/approvalLinks';
import { ensureClientFolder } from '@/lib/clientDrive';
import { ensureFolder } from '@/lib/google/drive';
import type { AttachedFile } from '@/lib/approvalRequests';

/** The request a public token opens, with its client's name and logo. Null when the token is unknown. */
export async function findRequestByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{30,60}$/.test(token)) return null;
  const req = await prisma.approvalRequest.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!req) return null;
  const [client, sender] = await Promise.all([
    prisma.client.findUnique({ where: { id: req.clientId }, select: { id: true, name: true, logoUrl: true, accountLeadId: true } }),
    prisma.user.findUnique({ where: { id: req.createdById }, select: { name: true } }),
  ]);
  if (!client) return null;
  return { req, client, senderName: sender?.name ?? 'Backbone' };
}

export const filesOf = (v: unknown): AttachedFile[] =>
  Array.isArray(v) ? (v as AttachedFile[]).filter((f) => f && typeof f.driveId === 'string' && typeof f.name === 'string') : [];

/** The client's Drive "Approvals" folder, making the client folder first if it has none yet. */
export async function approvalsFolder(client: { id: string; name: string; driveFolderId: string | null }): Promise<string> {
  let folderId = client.driveFolderId;
  if (!folderId) {
    folderId = await ensureClientFolder(client.name);
    await prisma.client.update({ where: { id: client.id }, data: { driveFolderId: folderId } });
  }
  return ensureFolder(folderId, 'Approvals');
}

/** The answer's fields with no unset values (Mongo matches "never written" separately from null). */
export const UNANSWERED = { AND: [{ OR: [{ decision: null }, { decision: { isSet: false } }] }, { OR: [{ revokedAt: null }, { revokedAt: { isSet: false } }] }] };

/** What the portal shows for one request (never the token or the code). */
export function publicView(r: Awaited<ReturnType<typeof prisma.approvalRequest.findFirstOrThrow>>, createdBy: string | null) {
  return {
    id: r.id, clientId: r.clientId, kind: r.kind ?? null, title: r.title, details: r.details, files: filesOf(r.files).map((f, i) => ({ i, name: f.name, mime: f.mime, size: f.size })),
    sentToName: r.sentToName, sentToEmail: r.sentToEmail, sentToPhone: r.sentToPhone,
    createdAt: r.createdAt, expiresAt: r.expiresAt, revokedAt: r.revokedAt, firstViewedAt: r.firstViewedAt, viewCount: r.viewCount,
    decision: r.decision, decidedAt: r.decidedAt, comment: r.comment,
    approverName: r.approverName, approverEmail: r.approverEmail, emailVerified: r.emailVerified, approverPhone: r.approverPhone,
    approverIp: r.approverIp, approverAgent: r.approverAgent, createdBy,
  };
}
