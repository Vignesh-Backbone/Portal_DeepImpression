import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createAuditLog } from '@/lib/audit';
import { budgetClients } from '@/lib/budgets/server';
import { isMonth, istMonth, monthLabel } from '@/lib/budgets/adBudgets';

/** GET ?month=YYYY-MM (default this month): each brand this person may see, with its budget rows for the month and last month's. */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const month = req.nextUrl.searchParams.get('month') ?? istMonth();
  if (!isMonth(month)) return NextResponse.json({ error: 'Month must look like 2026-12.' }, { status: 400 });
  const [y, m] = month.split('-').map(Number), prev = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}`;
  const allowed = await budgetClients(user);
  const clientId = req.nextUrl.searchParams.get('clientId');
  const ids = clientId ? (allowed && !allowed.includes(clientId) ? [] : [clientId]) : allowed;
  const clients = await prisma.client.findMany({ where: { status: 'ACTIVE', ...(ids ? { id: { in: ids } } : {}) }, select: { id: true, name: true, accountLead: { select: { name: true } } }, orderBy: { name: 'asc' } });
  const rows = await prisma.adBudget.findMany({ where: { clientId: { in: clients.map((c) => c.id) }, month: { in: [month, prev] } }, orderBy: { platform: 'asc' } });
  const setters = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.setById))] } }, select: { id: true, name: true } });
  const who = new Map(setters.map((u) => [u.id, u.name]));
  return NextResponse.json({
    data: {
      month, label: monthLabel(month), prev, prevLabel: monthLabel(prev),
      clients: clients.map((c) => {
        const mine = rows.filter((r) => r.clientId === c.id && r.month === month);
        const last = mine.reduce<typeof mine[number] | null>((a, r) => (!a || r.updatedAt > a.updatedAt ? r : a), null);
        return {
          id: c.id, name: c.name, kam: c.accountLead?.name ?? null,
          rows: mine.map((r) => ({ platform: r.platform, amount: r.amount, currency: r.currency })),
          prev: rows.filter((r) => r.clientId === c.id && r.month === prev).map((r) => ({ platform: r.platform, amount: r.amount, currency: r.currency })),
          setBy: last ? who.get(last.setById) ?? null : null, setAt: last?.updatedAt ?? null,
        };
      }),
    },
  });
}

const Body = z.object({
  clientId: z.string().min(1), month: z.string().refine(isMonth, 'Month must look like 2026-12.'),
  rows: z.array(z.object({ platform: z.string().trim().min(1).max(60), amount: z.number().min(0).max(1e10), currency: z.string().trim().min(3).max(3).default('INR') })).max(40),
});

/** PUT: replace one brand's budget rows for a month. */
export async function PUT(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the budgets.' }, { status: 400 });
  const { clientId, month, rows } = parsed.data;
  const allowed = await budgetClients(user);
  if (allowed && !allowed.includes(clientId)) return NextResponse.json({ error: 'You can set budgets only for your own brands.' }, { status: 403 });
  if (new Set(rows.map((r) => r.platform.toLowerCase())).size !== rows.length) return NextResponse.json({ error: 'Each platform can appear once.' }, { status: 400 });
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true, name: true } });
  if (!client) return NextResponse.json({ error: 'Client not found.' }, { status: 404 });
  const before = await prisma.adBudget.findMany({ where: { clientId, month } });
  await prisma.adBudget.deleteMany({ where: { clientId, month } });
  if (rows.length) await prisma.adBudget.createMany({ data: rows.map((r) => ({ clientId, month, platform: r.platform, amount: r.amount, currency: r.currency.toUpperCase(), setById: user.id })) });
  const fmt = (list: { platform: string; amount: number; currency: string }[]) => list.map((r) => `${r.platform} ${r.currency} ${r.amount}`).join('; ') || 'none';
  await createAuditLog(user.id, 'AD_BUDGET_SET', client.id, 'Client', { [`budget ${month}`]: { before: fmt(before), after: fmt(rows) } });
  return NextResponse.json({ data: { ok: true, count: rows.length } });
}
