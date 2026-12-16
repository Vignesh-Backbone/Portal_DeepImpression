import { finishStamp } from '@/lib/taskFinish';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { createTaskHistory } from '@/lib/taskHistory';
import { findByToken, linkState, textDoc } from '@/lib/approvalLinks';

const schema = z.object({
  decision: z.enum(['APPROVED', 'CHANGES']),
  name:     z.string().trim().max(80).optional(),
  feedback: z.string().trim().max(3000).optional(),
}).refine((d) => d.decision === 'APPROVED' || (d.feedback && d.feedback.length >= 3), { message: 'Tell us what to change', path: ['feedback'] });

/**
 * POST — the client's answer, from the public approval page (no sign-in; the token is the key).
 * Approve: the task leaves Client Review and moves to Done. Changes: it goes back to In Progress with the
 * client's words as a comment. Either way the assignee and whoever sent the link are notified.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await findByToken(token);
  if (!found) return NextResponse.json({ error: 'This link is not valid.' }, { status: 404 });
  const { link, task } = found;
  const state = linkState(link);
  if (state !== 'OPEN') {
    const msg = state === 'EXPIRED' ? 'This link has expired. Ask the team for a new one.' : state === 'REVOKED' ? 'This link was withdrawn by the team.' : 'An answer was already sent with this link. Thank you!';
    return NextResponse.json({ error: msg }, { status: 410 });
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid answer' }, { status: 400 });
  const { decision, name, feedback } = parsed.data;
  const who = name || link.sentTo || 'The client';

  // Claim the link first so a double-click can't answer twice
  const claimed = await prisma.clientApprovalLink.updateMany({
    // Mongo: a field that was never written is "unset", which `null` alone doesn't match
    where: { id: link.id, AND: [{ OR: [{ decision: null }, { decision: { isSet: false } }] }, { OR: [{ revokedAt: null }, { revokedAt: { isSet: false } }] }] },
    data:  { decision, decidedAt: new Date(), feedback: feedback || null },
  });
  if (claimed.count === 0) return NextResponse.json({ error: 'An answer was already sent with this link. Thank you!' }, { status: 410 });

  const actor = link.createdById; // the person who sent the link stands in as the actor in the history
  const newStatus = decision === 'APPROVED' ? 'DONE' : 'IN_PROGRESS';
  const moves = task.status !== 'CLOSED' && task.status !== newStatus;

  if (moves) {
    await prisma.task.update({
      where: { id: task.id },
      data: decision === 'APPROVED'
        ? { status: 'DONE', doneAt: new Date(), doneById: actor, ...(task.actualMinutes == null && task.focusMinutes ? { actualMinutes: task.focusMinutes } : {}) }
        : { status: 'IN_PROGRESS', ...finishStamp(task.status, 'IN_PROGRESS', actor) },
    });
    await createTaskHistory({
      taskId: task.id, actorId: actor, action: 'STATUS_CHANGED', fieldName: 'status',
      oldValue: task.status.replace(/_/g, ' ').toLowerCase(), newValue: newStatus.replace(/_/g, ' ').toLowerCase(),
      oldRawValue: task.status, newRawValue: newStatus,
      metadata: { via: 'client-approval-link', client: who },
    }, prisma);
  }

  const text = decision === 'APPROVED'
    ? `✅ ${who} approved this${task.deliverableVersion ? ` (v${task.deliverableVersion})` : ''} through the approval link.${feedback ? `\n${feedback}` : ''}`
    : `✏️ ${who} asked for changes through the approval link:\n${feedback}`;
  await prisma.comment.create({ data: { taskId: task.id, authorId: actor, body: textDoc(text), bodyText: text } });

  const notifyIds = [...new Set([task.assigneeId, link.createdById, task.reporterId].filter((x): x is string => !!x))];
  const title = decision === 'APPROVED' ? `Client approved: ${task.title}` : `Client wants changes: ${task.title}`;
  const body = decision === 'APPROVED'
    ? `${who} approved it${moves ? ', so it moved to Done' : ''}.`
    : `${who}: ${(feedback ?? '').slice(0, 180)}${moves ? ' — it moved back to In Progress.' : ''}`;
  await Promise.all(notifyIds.map((uid) => createNotification(uid, decision === 'APPROVED' ? 'TASK_DONE' : 'TASK_ASSIGNED', title, body, `/tasks?task=${task.id}`)));

  return NextResponse.json({ data: { ok: true, decision } });
}
