import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canSee, requireCommandCentre } from '@/lib/commandCentreAccess';
import { totalsOf } from '@/lib/planning';
import { isMonth, targetId } from '@/lib/planningServer';

const body = z.object({
  brand: z.string().trim().min(1).max(80), month: z.string().refine(isMonth, 'Pick a month'), growthPct: z.number().min(-90).max(500),
  lines: z.array(z.object({
    platform: z.string().max(80), sku: z.string().max(200), product: z.string().max(300),
    units: z.number().int().min(0).max(1e8), revenue: z.number().min(0).max(1e12), adSpend: z.number().min(0).max(1e12),
  })).min(1).max(3000),
  /** The approval request the plan was just sent with: the plan then waits for the brand's answer. */
  requestId: z.string().max(60).optional(),
  /** Admins only: open an approved plan again. */
  reopen: z.boolean().optional(),
});

/** PUT: save a brand's SKU-wise plan for a month. An approved plan is locked; an admin can open it again. */
export async function PUT(req: NextRequest) {
  const { user, scope, error } = await requireCommandCentre();
  if (error) return error;
  if (user.viewingAs) return NextResponse.json({ error: 'Read-only while viewing as someone else.' }, { status: 403 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  const d = parsed.data, id = targetId(d.brand, d.month);
  if (!canSee(scope, d.brand)) return NextResponse.json({ error: 'That brand is not one of yours.' }, { status: 403 });
  const had = await prisma.monthlyTarget.findUnique({ where: { id }, select: { status: true } });
  if (had?.status === 'APPROVED' && !(d.reopen && user.role === 'ADMIN')) return NextResponse.json({ error: 'The brand has approved this plan, so it is locked. An admin can open it again.' }, { status: 409 });
  if (d.requestId && !(await prisma.approvalRequest.count({ where: { id: d.requestId, kind: 'MONTHLY_PLAN', ref: id } }))) return NextResponse.json({ error: 'That approval request is not for this plan.' }, { status: 400 });
  const t = totalsOf(d.lines);
  const data = {
    brand: d.brand, month: d.month, growthPct: d.growthPct, lines: d.lines as unknown as object[], units: t.units, revenue: t.revenue, adSpend: t.adSpend, updatedById: user.id,
    status: d.requestId ? 'SENT' : 'DRAFT', requestId: d.requestId ?? null, sentAt: d.requestId ? new Date() : null, decidedAt: null,
  };
  const saved = await prisma.monthlyTarget.upsert({ where: { id }, create: { id, ...data }, update: data });
  return NextResponse.json({ data: { status: saved.status, units: saved.units, revenue: saved.revenue, adSpend: saved.adSpend } });
}
