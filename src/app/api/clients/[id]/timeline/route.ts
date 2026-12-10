import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { loadClient, canManageClient } from '@/lib/clientAccess';
import { DECISION_LABEL, type Decision } from '@/lib/approvalRequestRules';
import { taskVisibilityFilter } from '@/lib/taskVisibility';
import { taskViewer } from '@/lib/taskViewer';
import { NOTE_LABEL, mergeTimeline, type NoteKind, type TimelineEvent } from '@/lib/clientRules';

const PER_SOURCE = 60;
const PAGE = 40;
const iso = (d: Date) => d.toISOString();

/**
 * GET ?before=<iso> - everything we have done for this client, newest first: tasks created and finished, sent to the
 * client, approvals, reports, projects, logins added (names only), and the calls and notes people wrote down.
 * Tasks a person may not see (private ones) are left out for them, like everywhere else.
 */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  const beforeRaw = req.nextUrl.searchParams.get('before');
  const before = beforeRaw && !Number.isNaN(Date.parse(beforeRaw)) ? new Date(beforeRaw) : new Date(Date.now() + 86_400_000);

  const tasks = await prisma.task.findMany({
    where: { clientId: id, deletedAt: { isSet: false }, ...taskVisibilityFilter(await taskViewer(user)) },
    select: { id: true, humanId: true, title: true }, take: 4000,
  });
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const taskIds = tasks.map((t) => t.id);
  const projects = await prisma.project.findMany({ where: { clientId: id }, select: { id: true, name: true, createdAt: true } });

  const [history, links, reports, logins, notes] = await Promise.all([
    taskIds.length ? prisma.taskHistory.findMany({
      where: {
        taskId: { in: taskIds }, createdAt: { lt: before },
        OR: [{ action: 'TASK_CREATED' }, { action: 'TASK_CLOSED' }, { action: 'STATUS_CHANGED', newRawValue: { in: ['DONE', 'CLIENT_REVIEW', 'CLOSED'] } }],
      },
      orderBy: { createdAt: 'desc' }, take: PER_SOURCE, select: { id: true, taskId: true, action: true, newRawValue: true, createdAt: true, actorId: true },
    }) : [],
    taskIds.length ? prisma.clientApprovalLink.findMany({
      where: { taskId: { in: taskIds }, OR: [{ createdAt: { lt: before } }, { decidedAt: { lt: before } }] },
      orderBy: { createdAt: 'desc' }, take: PER_SOURCE,
    }) : [],
    projects.length ? prisma.projectReport.findMany({
      where: { projectId: { in: projects.map((p) => p.id) }, status: { in: ['SAVED', 'SHARED'] }, generatedAt: { lt: before } },
      orderBy: { generatedAt: 'desc' }, take: PER_SOURCE, select: { id: true, title: true, generatedAt: true },
    }) : [],
    prisma.credential.findMany({ where: { clientId: id, createdAt: { lt: before } }, orderBy: { createdAt: 'desc' }, take: PER_SOURCE, select: { id: true, service: true, label: true, createdAt: true, createdById: true } }),
    prisma.clientNote.findMany({ where: { clientId: id, occurredAt: { lt: before } }, orderBy: { occurredAt: 'desc' }, take: PER_SOURCE }),
  ]);

  // Brand approval requests: only for the people who may see them (admins and the account lead)
  const requests = canManageClient(user, client) ? await prisma.approvalRequest.findMany({
    where: { clientId: id, OR: [{ createdAt: { lt: before } }, { decidedAt: { lt: before } }] },
    orderBy: { createdAt: 'desc' }, take: PER_SOURCE,
    select: { id: true, title: true, createdAt: true, createdById: true, decision: true, decidedAt: true, comment: true, approverName: true, approverEmail: true, emailVerified: true, approverPhone: true },
  }) : [];

  const actorIds = [...new Set([...history.map((h) => h.actorId), ...logins.map((l) => l.createdById), ...notes.map((n) => n.authorId), ...requests.map((r) => r.createdById)])];
  const people = actorIds.length ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } }) : [];
  const who = (uid: string) => people.find((p) => p.id === uid)?.name ?? null;
  const label = (t?: { humanId: string; title: string }) => (t ? `${t.humanId} ${t.title}` : 'a task');

  const work: TimelineEvent[] = history.flatMap((h): TimelineEvent[] => {
    const t = taskById.get(h.taskId);
    const href = `/tasks?task=${h.taskId}`;
    if (h.action === 'TASK_CREATED') return [{ id: `h${h.id}`, at: iso(h.createdAt), group: 'WORK', title: `Task created: ${label(t)}`, actor: who(h.actorId), href }];
    if (h.action === 'TASK_CLOSED' || h.newRawValue === 'CLOSED') return [{ id: `h${h.id}`, at: iso(h.createdAt), group: 'WORK', title: `Closed: ${label(t)}`, actor: who(h.actorId), href }];
    if (h.newRawValue === 'DONE') return [{ id: `h${h.id}`, at: iso(h.createdAt), group: 'WORK', title: `Done: ${label(t)}`, actor: who(h.actorId), href }];
    if (h.newRawValue === 'CLIENT_REVIEW') return [{ id: `h${h.id}`, at: iso(h.createdAt), group: 'APPROVAL', title: `Sent to the client for review: ${label(t)}`, actor: who(h.actorId), href }];
    return [];
  });

  const approvals: TimelineEvent[] = links.flatMap((l): TimelineEvent[] => {
    const t = taskById.get(l.taskId);
    const href = `/tasks?task=${l.taskId}`;
    const out: TimelineEvent[] = [];
    if (l.createdAt < before) out.push({ id: `a${l.id}`, at: iso(l.createdAt), group: 'APPROVAL', title: `Approval link ${l.sentTo ? `for ${l.sentTo} ` : ''}created: ${label(t)}`, href });
    if (l.decidedAt && l.decidedAt < before) {
      out.push({
        id: `d${l.id}`, at: iso(l.decidedAt), group: 'APPROVAL', href,
        title: `${l.decision === 'APPROVED' ? 'Client approved' : 'Client asked for changes on'}: ${label(t)}`, detail: l.feedback ?? null,
      });
    }
    return out;
  });

  const href = `/clients/${id}?tab=approvals`;
  const brandApprovals: TimelineEvent[] = requests.flatMap((r): TimelineEvent[] => {
    const out: TimelineEvent[] = [];
    if (r.createdAt < before) out.push({ id: `q${r.id}`, at: iso(r.createdAt), group: 'APPROVAL', title: `Approval requested: ${r.title}`, actor: who(r.createdById), href });
    if (r.decision && r.decidedAt && r.decidedAt < before) {
      const by = `${r.approverName ?? 'Client'}${r.approverEmail ? ` (${r.approverEmail}${r.emailVerified ? ', verified' : ''})` : r.approverPhone ? ` (WhatsApp ${r.approverPhone}, not verified)` : ''}`;
      out.push({ id: `qd${r.id}`, at: iso(r.decidedAt), group: 'APPROVAL', title: `${DECISION_LABEL[r.decision as Decision] ?? r.decision} by ${by}: ${r.title}`, detail: r.comment, href });
    }
    return out;
  });

  const rest: TimelineEvent[] = [
    ...reports.map((r): TimelineEvent => ({ id: `r${r.id}`, at: iso(r.generatedAt), group: 'REPORT', title: `Report saved: ${r.title}`, href: `/reports/${r.id}` })),
    ...projects.filter((p) => p.createdAt < before).map((p): TimelineEvent => ({ id: `p${p.id}`, at: iso(p.createdAt), group: 'PROJECT', title: `Project started: ${p.name}` })),
    ...logins.map((l): TimelineEvent => ({ id: `l${l.id}`, at: iso(l.createdAt), group: 'LOGIN', title: `Login added: ${l.service}${l.label ? ` (${l.label})` : ''}`, actor: who(l.createdById), href: '/vault' })),
    ...notes.map((n): TimelineEvent => ({
      id: `n${n.id}`, at: iso(n.occurredAt), group: n.kind === 'NOTE' ? 'NOTE' : 'CONTACT',
      title: NOTE_LABEL[n.kind as NoteKind] ?? 'Note', detail: n.body, actor: who(n.authorId),
    })),
  ];

  const created = await prisma.client.findUnique({ where: { id }, select: { createdAt: true } });
  const start: TimelineEvent[] = created && created.createdAt < before ? [{ id: 'start', at: iso(created.createdAt), group: 'PROJECT', title: `${client.name} became a client` }] : [];

  return NextResponse.json({ data: mergeTimeline([work, approvals, brandApprovals, rest, start], PAGE) });
}
