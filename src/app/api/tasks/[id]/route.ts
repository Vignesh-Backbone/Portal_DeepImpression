import { finishStamp } from '@/lib/taskFinish';
import { NextRequest, NextResponse, after } from 'next/server';
import { mayHandOver } from '@/lib/taskHandover';
import { prisma } from '@/lib/prisma';
import { updateTaskSchema, updateBugSchema } from '@/lib/validations/task';
import { requireAuth } from '@/lib/requireAuth';
import { createNotification } from '@/lib/notifications';
import { recordTaskChanges, createTaskHistory } from '@/lib/taskHistory';
import { formatEffort } from '@/lib/effortUtils';
import { SEVERITY_CONFIG } from '@/lib/bugUtils';
import { isTaskBlocked, wouldCreateCycle } from '@/lib/dependencies';
import { canViewTask } from '@/lib/taskVisibility';
import { taskViewer } from '@/lib/taskViewer';
import { mayPrioritise } from '@/lib/taskOversight';
import { checkStatusMove, modeOf, type ParticipantLite } from '@/lib/taskAssignment';
import { TASK_STATUS_CONFIG, isValidTransition } from '@/lib/taskStatusConfig';
import type { BugSeverity } from '@prisma/client';

const TASK_DETAIL_SELECT = {
  id: true, humanId: true, title: true, description: true,
  status: true, priority: true,
  assigneeId: true, reporterId: true, dueDate: true,
  parentId: true, deletedAt: true, createdAt: true, updatedAt: true,
  estimatedMinutes: true, actualMinutes: true, effortVariance: true,
  closedAt: true, closedById: true,
  // Bug fields
  itemType: true, severity: true, stepsToReproduce: true,
  expectedBehavior: true, actualBehavior: true, environment: true,
  affectedVersion: true, fixedInVersion: true,
  isBugVerified: true, verifiedById: true, verifiedAt: true,
  isPrivate: true, momId: true,
  // Agency work-management fields
  clientId: true, projectId: true, team: true, phase: true,
  dependsOn: true, isGate: true, needsClientApproval: true, reviewerChain: true,
  deliverableLinks: true, deliverableVersion: true,
  assignMode: true,
  participants: {
    select: {
      userId: true, kind: true, role: true, partDone: true, partDoneAt: true,
      user: { select: { id: true, name: true, avatarUrl: true } },
    },
    orderBy: { createdAt: 'asc' as const },
  },
  project:    { select: { id: true, name: true, prefix: true } },
  client:     { select: { id: true, name: true } },
  assignee: { select: { id: true, name: true, avatarUrl: true } },
  reporter: { select: { id: true, name: true, avatarUrl: true } },
  closedBy: { select: { id: true, name: true } },
  subTasks: {
    where:  { deletedAt: { isSet: false } },
    select: { id: true, humanId: true, title: true, status: true },
  },
  comments: {
    orderBy: { createdAt: 'asc' as const },
    select: {
      id: true, taskId: true, authorId: true,
      body: true, bodyText: true, deletedAt: true,
      createdAt: true, updatedAt: true,
      author:   { select: { id: true, name: true, avatarUrl: true, designation: true } },
      mentions: { select: { userId: true, user: { select: { id: true, name: true } } } },
    },
  },
  history: {
    orderBy: { createdAt: 'asc' as const },
    select: {
      id: true, taskId: true, actorId: true, action: true,
      fieldName: true, oldValue: true, newValue: true,
      oldRawValue: true, newRawValue: true, metadata: true, createdAt: true,
      actor: { select: { id: true, name: true, avatarUrl: true } },
    },
  },
  _count: { select: { comments: true, subTasks: true } },
} as const;

// Fields that shape who the work belongs to and how it is approved. Only admins and whoever created the
// task may change these; the people working on it can still move it, edit it and log their effort.
const STRUCTURAL_FIELDS = ['assigneeId', 'clientId', 'projectId', 'isPrivate', 'team', 'phase', 'reviewerChain', 'isGate', 'needsClientApproval'] as const;

const BEFORE_SELECT = {
  status: true, priority: true, title: true, description: true,
  dueDate: true, assigneeId: true, estimatedMinutes: true, actualMinutes: true,
  itemType: true, severity: true, dependsOn: true,
  clientId: true, projectId: true, isPrivate: true, team: true, phase: true, reviewerChain: true, isGate: true, needsClientApproval: true,
  assignee: { select: { name: true } },
} as const;

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending', IN_PROGRESS: 'In Progress', IN_REVIEW: 'In Review', CLOSED: 'Closed',
};

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  try {
    const data = await prisma.task.findUnique({ where: { id: params.id }, select: TASK_DETAIL_SELECT });
    if (!data || data.deletedAt) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (!canViewTask(data, await taskViewer(user))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ data });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  const body = await req.json() as Record<string, unknown>;

  // Determine which schema to use based on the stored item type
  const existing = await prisma.task.findUnique({
    where:  { id: params.id },
    select: {
      itemType: true, isPrivate: true, clientId: true, assigneeId: true, reporterId: true, assignMode: true,
      participants: { select: { userId: true, kind: true, role: true, partDone: true, user: { select: { name: true } } } },
    },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!canViewTask(existing, await taskViewer(user))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const schema = existing.itemType === 'BUG' ? updateBugSchema : updateTaskSchema;
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  // An empty string means "no project" — normalize to null so it can never
  // collide with a real project id (only when the field was actually sent;
  // undefined still means "leave it alone").
  if (parsed.data.projectId === '') parsed.data.projectId = null;

  try {
    const before = await prisma.task.findUnique({ where: { id: params.id }, select: BEFORE_SELECT });
    if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    // Who may change a task: admins, its creator, and the people working on it. Someone who can merely
    // see it (a colleague) can read and comment, but not edit.
    const isAdmin    = user.role === 'ADMIN';
    const isReporter = existing.reporterId === user.id;
    const involved   = isAdmin || isReporter || existing.assigneeId === user.id || existing.participants.some((p) => p.userId === user.id);
    if (!involved) {
      // Task leads may set the priority of a task they are not on (and nothing else).
      const sentKeys = Object.entries(parsed.data as Record<string, unknown>).filter(([, v]) => v !== undefined).map(([k]) => k);
      const me = sentKeys.length === 1 && sentKeys[0] === 'priority' ? await prisma.user.findUnique({ where: { id: user.id }, select: { moduleAccess: true } }) : null;
      if (!mayPrioritise({ moduleAccess: me?.moduleAccess, sent: sentKeys })) {
        return NextResponse.json({ error: 'Only the people working on this task, its creator or an admin can change it.' }, { status: 403 });
      }
    }
    if (!isAdmin && !isReporter) {
      const sent = parsed.data as Record<string, unknown>;
      const was  = before as unknown as Record<string, unknown>;
      const changed = STRUCTURAL_FIELDS.filter((k) => sent[k] !== undefined && JSON.stringify(sent[k]) !== JSON.stringify(was[k] ?? null));
      if (changed.length > 0) {
        // People on the "reassign" list may pass a task that is assigned to them on to someone else.
        let handover = false;
        if (existing.assigneeId === user.id && changed.length === 1 && changed[0] === 'assigneeId') {
          const me = await prisma.user.findUnique({ where: { id: user.id }, select: { moduleAccess: true } });
          handover = mayHandOver({ moduleAccess: me?.moduleAccess, assigneeId: existing.assigneeId, userId: user.id, changed });
        }
        if (!handover) {
          return NextResponse.json({ error: 'Only the task creator or an admin can change who it is assigned to, its client, project, privacy or approval settings.', code: 'NOT_ALLOWED' }, { status: 403 });
        }
      }
    }

    // Shared work rules: a TOGETHER task can't reach review until every part is done,
    // and an open OFFER can't move until somebody accepts it.
    const mode = modeOf(existing);
    const people: ParticipantLite[] = existing.participants.map((p) => ({
      userId: p.userId, kind: p.kind, role: p.role, partDone: p.partDone, name: p.user.name,
    }));
    if (parsed.data.status && parsed.data.status !== before.status) {
      // The board's rule, held here too so no caller (Claude, Beebi, a script) can skip stages:
      // non-admins move forward one step at a time; backward is always allowed.
      if (TASK_STATUS_CONFIG[before.status] && TASK_STATUS_CONFIG[parsed.data.status]) {
        const step = isValidTransition(before.status, parsed.data.status, existing.itemType, isAdmin);
        if (!step.valid) return NextResponse.json({ error: step.reason, code: 'STAGE_SKIPPED' }, { status: 400 });
      }
      const check = checkStatusMove({ assignMode: existing.assignMode, assigneeId: before.assigneeId }, people, parsed.data.status);
      if (!check.ok) return NextResponse.json({ error: check.message, code: check.code }, { status: 400 });
    }

    const isClosing   = parsed.data.status === 'CLOSED' && before.status !== 'CLOSED';
    const isReopening = before.status === 'CLOSED' && !!parsed.data.status && parsed.data.status !== 'CLOSED';

    // Server-side guard: actual effort required to close
    if (isClosing && (!parsed.data.actualMinutes || parsed.data.actualMinutes < 1)) {
      return NextResponse.json(
        { error: 'Actual effort is required to close a task.', code: 'ACTUAL_EFFORT_REQUIRED' },
        { status: 400 },
      );
    }

    // Server-side guard: a blocked task (unmet dependency) cannot start.
    if (parsed.data.status === 'IN_PROGRESS' && before.status !== 'IN_PROGRESS' && user.role !== 'ADMIN') {
      const depTasks = before.dependsOn.length
        ? await prisma.task.findMany({ where: { id: { in: before.dependsOn } }, select: { id: true, status: true } })
        : [];
      if (isTaskBlocked({ dependsOn: before.dependsOn }, depTasks)) {
        return NextResponse.json(
          { error: 'This task is blocked by an unfinished dependency and cannot move to In Progress.', code: 'TASK_BLOCKED' },
          { status: 400 },
        );
      }
    }

    // Server-side guard: reject dependency changes that would create a cycle.
    if (parsed.data.dependsOn) {
      const allTasks = await prisma.task.findMany({
        where:  { deletedAt: { isSet: false } },
        select: { id: true, dependsOn: true },
      });
      for (const depId of parsed.data.dependsOn) {
        if (wouldCreateCycle(params.id, depId, allTasks)) {
          return NextResponse.json(
            { error: `Adding this dependency would create a cycle.`, code: 'DEPENDENCY_CYCLE' },
            { status: 400 },
          );
        }
      }
    }

    // Strip completionNote + bug-specific fields from base update
    const { completionNote, severity, stepsToReproduce, expectedBehavior, actualBehavior, environment, affectedVersion, fixedInVersion, isBugVerified, ...taskFields } = parsed.data as Record<string, unknown> & { completionNote?: string; severity?: BugSeverity; stepsToReproduce?: string[]; expectedBehavior?: string; actualBehavior?: string; environment?: Record<string, string>; affectedVersion?: string; fixedInVersion?: string; isBugVerified?: boolean };

    const updateData: Parameters<typeof prisma.task.update>[0]['data'] = {
      ...taskFields,
      // null (or an emptied date box) takes the date off; not sent = leave it
      dueDate: parsed.data.dueDate === undefined ? undefined : parsed.data.dueDate ? new Date(parsed.data.dueDate) : null,
    };

    // Who owns a shared task is managed through its people list, not the assignee field.
    if (mode === 'TOGETHER') delete updateData.assigneeId;
    // An admin assigning an open offer by hand settles it: that person now owns it.
    const closesOffer = mode === 'OFFER' && !before.assigneeId && !!parsed.data.assigneeId;
    if (closesOffer) updateData.assignMode = 'SINGLE';

    Object.assign(updateData, finishStamp(before.status, parsed.data.status, user.id));

    if (isClosing) {
      updateData.closedAt       = new Date();
      updateData.closedById     = user.id;
      updateData.effortVariance = (parsed.data.actualMinutes ?? 0) - (before.estimatedMinutes ?? 0);
    }

    if (isReopening) {
      updateData.closedAt       = null;
      updateData.closedById     = null;
      updateData.effortVariance = null;
      updateData.actualMinutes  = null;
    }

    // ── Bug-specific field updates ────────────────────────────────────────────
    if (before.itemType === 'BUG') {
      if (severity !== undefined && severity !== before.severity) {
        updateData.severity = severity;
        await createTaskHistory(
          {
            taskId:      params.id,
            actorId:     user.id,
            action:      'SEVERITY_CHANGED',
            fieldName:   'severity',
            oldValue:    before.severity ? (SEVERITY_CONFIG[before.severity as BugSeverity]?.label ?? String(before.severity)) : 'None',
            newValue:    SEVERITY_CONFIG[severity as BugSeverity]?.label ?? String(severity),
            oldRawValue: before.severity ?? undefined,
            newRawValue: String(severity),
          },
          prisma,
        );
        // Notify assignee + all admins when severity escalates to CRITICAL or HIGH
        if (severity === 'CRITICAL' || severity === 'HIGH') {
          const severityLabel = SEVERITY_CONFIG[severity as BugSeverity]?.label ?? severity;
          const taskForNotif = await prisma.task.findUnique({ where: { id: params.id }, select: { title: true, assigneeId: true } });
          if (taskForNotif?.assigneeId && taskForNotif.assigneeId !== user.id) {
            await createNotification(
              taskForNotif.assigneeId,
              'BUG_SEVERITY_CHANGED',
              `Bug severity escalated to ${severityLabel}`,
              taskForNotif.title,
              `/tasks?task=${params.id}`,
            );
          }
          const admins = await prisma.user.findMany({ where: { role: 'ADMIN', isActive: true }, select: { id: true } });
          for (const admin of admins) {
            if (admin.id !== user.id) {
              await createNotification(
                admin.id,
                'BUG_SEVERITY_CHANGED',
                `Bug severity escalated to ${severityLabel}`,
                taskForNotif?.title ?? 'A bug',
                `/tasks?task=${params.id}`,
              );
            }
          }
        }
      }
      if (stepsToReproduce !== undefined) {
        updateData.stepsToReproduce = stepsToReproduce;
        await createTaskHistory(
          { taskId: params.id, actorId: user.id, action: 'STEPS_UPDATED', metadata: { stepsCount: stepsToReproduce.length } },
          prisma,
        );
      }
      if (environment !== undefined) {
        updateData.environment = environment;
        await createTaskHistory(
          { taskId: params.id, actorId: user.id, action: 'ENVIRONMENT_UPDATED', metadata: { environment } },
          prisma,
        );
      }
      if (fixedInVersion !== undefined) {
        updateData.fixedInVersion = fixedInVersion;
        await createTaskHistory(
          { taskId: params.id, actorId: user.id, action: 'FIXED_VERSION_SET', newValue: fixedInVersion },
          prisma,
        );
      }
      if (affectedVersion !== undefined) {
        updateData.affectedVersion = affectedVersion;
        await createTaskHistory(
          { taskId: params.id, actorId: user.id, action: 'AFFECTED_VERSION_SET', newValue: affectedVersion },
          prisma,
        );
      }
      if (expectedBehavior !== undefined) updateData.expectedBehavior = expectedBehavior;
      if (actualBehavior   !== undefined) updateData.actualBehavior   = actualBehavior;
    }

    const data = await prisma.task.update({
      where:  { id: params.id },
      data:   updateData,
      select: TASK_DETAIL_SELECT,
    });

    if (closesOffer) {
      await prisma.taskParticipant.deleteMany({ where: { taskId: params.id, kind: 'OFFEREE' } });
    }

    // Resolve new assignee name for history diff
    let afterAssigneeName: string | null = null;
    if (parsed.data.assigneeId && parsed.data.assigneeId !== before.assigneeId) {
      const emp = await prisma.user.findUnique({
        where:  { id: parsed.data.assigneeId },
        select: { name: true },
      });
      afterAssigneeName = emp?.name ?? null;
    }

    // Record all field-level changes
    await recordTaskChanges({
      taskId:  params.id,
      actorId: user.id,
      before: {
        status:           before.status,
        assigneeId:       before.assigneeId,
        assigneeName:     before.assignee?.name ?? null,
        priority:         before.priority,
        title:            before.title,
        description:      before.description,
        dueDate:          before.dueDate,
        estimatedMinutes: before.estimatedMinutes,
        actualMinutes:    before.actualMinutes,
      },
      after: {
        status:           data.status,
        assigneeId:       data.assigneeId,
        assigneeName:     afterAssigneeName ?? before.assignee?.name ?? null,
        priority:         data.priority,
        title:            data.title,
        description:      data.description,
        dueDate:          data.dueDate,
        estimatedMinutes: data.estimatedMinutes,
        actualMinutes:    data.actualMinutes,
      },
      prisma,
    });

    // Milestone: TASK_CLOSED
    if (isClosing) {
      const actualMins = parsed.data.actualMinutes ?? 0;
      await createTaskHistory(
        {
          taskId:   params.id,
          actorId:  user.id,
          action:   'TASK_CLOSED',
          metadata: {
            estimatedMinutes: before.estimatedMinutes,
            actualMinutes:    actualMins,
            effortVariance:   actualMins - (before.estimatedMinutes ?? 0),
            completionNote:   completionNote ?? null,
          },
        },
        prisma,
      );

      // Post completion note as a comment
      if (completionNote?.trim()) {
        await prisma.comment.create({
          data: {
            taskId:   params.id,
            authorId: user.id,
            body:     {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: completionNote.trim() }] }],
            },
            bodyText: completionNote.trim(),
          },
        });
      }
    }

    // Milestone: TASK_REOPENED
    if (isReopening && parsed.data.status) {
      await createTaskHistory(
        {
          taskId:     params.id,
          actorId:    user.id,
          action:     'TASK_REOPENED',
          fieldName:  'status',
          oldValue:   'Closed',
          newValue:   STATUS_LABEL[parsed.data.status] ?? parsed.data.status,
          oldRawValue: 'CLOSED',
          newRawValue: parsed.data.status,
        },
        prisma,
      );
    }

    // Notify new assignee
    const newAssigneeId = parsed.data.assigneeId;
    if (newAssigneeId && newAssigneeId !== before.assigneeId && newAssigneeId !== user.id) {
      // Sent after the reply goes out: the bell, phone alert, Slack and email together take several seconds,
      // and the person changing the assignee should not have to wait for them.
      after(async () => {
        const actor = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true } });
        await createNotification(
          newAssigneeId,
          'TASK_ASSIGNED',
          `You were assigned "${data.title}"`,
          `${actor?.name ?? 'Someone'} assigned you a task.`,
          `/tasks?task=${data.id}`,
        );
      });
    }

    // Recompute blocked flag for dependents and notify newly-unblocked assignees.
    if (data.status === 'DONE' && before.status !== 'DONE') {
      const dependents = await prisma.task.findMany({
        where:  { dependsOn: { has: params.id }, deletedAt: { isSet: false } },
        select: { id: true, title: true, assigneeId: true, dependsOn: true },
      });
      if (dependents.length > 0) {
        const depIds = [...new Set(dependents.flatMap((t) => t.dependsOn))];
        const depTasks = await prisma.task.findMany({ where: { id: { in: depIds } }, select: { id: true, status: true } });
        for (const dep of dependents) {
          // "Newly" unblocked: was blocked before this write (using the old status
          // for params.id), and is fully unblocked now (using the fresh statuses).
          const scopeBefore = depTasks.map((t) => t.id === params.id ? { ...t, status: before.status } : t);
          const wasBlocked  = isTaskBlocked(dep, scopeBefore);
          const isBlockedNow = isTaskBlocked(dep, depTasks);
          if (wasBlocked && !isBlockedNow && dep.assigneeId) {
            await createNotification(
              dep.assigneeId,
              'SYSTEM',
              `"${dep.title}" is no longer blocked`,
              `"${data.title}" was marked Done, so this task is now ready to start.`,
              `/tasks?task=${dep.id}`,
            );
          }
        }
      }
    }

    return NextResponse.json({ data });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  try {
    const task = await prisma.task.findUnique({
      where:  { id: params.id },
      select: { reporterId: true, assigneeId: true, isPrivate: true, participants: { select: { userId: true } } },
    });
    if (!task) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (!canViewTask(task, await taskViewer(user))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    if (task.reporterId !== user.id && user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await prisma.task.update({ where: { id: params.id }, data: { deletedAt: new Date() } });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
