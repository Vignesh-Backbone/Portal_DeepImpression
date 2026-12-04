import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { computeEngagementHealth } from '@/lib/engagementHealth';
import { z } from 'zod';

const updateProjectSchema = z.object({
  name:        z.string().min(1).max(150).optional(),
  description: z.string().optional(),
  type:        z.enum(['FULL_REVAMP', 'LP_BUILD', 'RETAINER', 'CUSTOM']).optional(),
  startDate:   z.string().nullable().optional(),
  targetDate:  z.string().nullable().optional(),
  status:      z.enum(['ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED']).optional(),
});

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { error } = await requireAuth();
  if (error) return error;

  try {
    const project = await prisma.project.findUnique({
      where:   { id: params.id },
      include: { client: { select: { id: true, name: true } } },
    });
    if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });

    const tasks = await prisma.task.findMany({
      where:  { projectId: params.id, deletedAt: { isSet: false } },
      select: {
        id: true, humanId: true, title: true, status: true, dueDate: true, isGate: true,
        dependsOn: true, team: true, phase: true, priority: true, itemType: true,
        assignee: { select: { id: true, name: true, avatarUrl: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const data = { ...project, tasks, ...computeEngagementHealth(tasks) };
    return NextResponse.json({ data });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — ADMIN only' }, { status: 403 });
  }

  const body   = await req.json() as unknown;
  const parsed = updateProjectSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    const { startDate, targetDate, ...rest } = parsed.data;
    const data = await prisma.project.update({
      where: { id: params.id },
      data: {
        ...rest,
        ...(startDate  !== undefined ? { startDate:  startDate  ? new Date(startDate)  : null } : {}),
        ...(targetDate !== undefined ? { targetDate: targetDate ? new Date(targetDate) : null } : {}),
      },
      include: { client: { select: { id: true, name: true } } },
    });
    return NextResponse.json({ data });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const project = await prisma.project.findUnique({
      where:   { id: params.id },
      include: { _count: { select: { tasks: true } } },
    });
    if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });

    if (project._count.tasks > 0) {
      return NextResponse.json(
        { error: `Cannot delete — this project has ${project._count.tasks} task(s). Reassign or remove them first.` },
        { status: 409 },
      );
    }

    await prisma.project.delete({ where: { id: params.id } });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
