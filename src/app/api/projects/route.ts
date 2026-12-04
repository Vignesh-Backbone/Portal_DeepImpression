import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { computeEngagementHealth } from '@/lib/engagementHealth';
import { z } from 'zod';

const createProjectSchema = z.object({
  clientId:    z.string().min(1, 'Client is required'),
  name:        z.string().min(1).max(150),
  description: z.string().optional(),
  prefix:      z.string().min(1).max(10).toUpperCase(),
  type:        z.enum(['FULL_REVAMP', 'LP_BUILD', 'RETAINER', 'CUSTOM']).default('CUSTOM'),
  startDate:   z.string().optional(),
  targetDate:  z.string().optional(),
});

export async function GET(req: NextRequest) {
  const { error } = await requireAuth();
  if (error) return error;

  const clientId = req.nextUrl.searchParams.get('clientId') ?? undefined;

  try {
    const projects = await prisma.project.findMany({
      where:   clientId ? { clientId } : undefined,
      orderBy: { name: 'asc' },
      include: {
        client: { select: { id: true, name: true } },
        _count: { select: { tasks: true } },
      },
    });

    // Health/percent-complete are computed, not stored — resolve per project.
    const data = await Promise.all(
      projects.map(async (p) => {
        const tasks = await prisma.task.findMany({
          where:  { projectId: p.id, deletedAt: { isSet: false } },
          select: { id: true, status: true, dueDate: true, isGate: true, dependsOn: true },
        });
        return { ...p, ...computeEngagementHealth(tasks) };
      }),
    );

    return NextResponse.json({ data });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;

  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — ADMIN only' }, { status: 403 });
  }

  const body   = await req.json() as unknown;
  const parsed = createProjectSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    const { startDate, targetDate, ...rest } = parsed.data;
    const data = await prisma.project.create({
      data: {
        ...rest,
        startDate:  startDate  ? new Date(startDate)  : undefined,
        targetDate: targetDate ? new Date(targetDate) : undefined,
      },
      include: { client: { select: { id: true, name: true } } },
    });
    return NextResponse.json({ data }, { status: 201 });
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'P2002') {
      return NextResponse.json({ error: 'That prefix is already in use by another project.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
