import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { clientViewer } from '@/lib/clientPortal/access';
import { accountsOf, saveExpenses } from '@/lib/amazon/sp/view/data';
import { readCost } from '@/lib/amazon/sp/view/profit';

const schema = z.object({ account: z.string().min(1).max(60), expenses: z.array(z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/), amount: z.union([z.string().max(20), z.number(), z.null()]), note: z.string().max(200).nullish() })).min(1).max(24) });

/**
 * POST /api/client/amazon/expenses : a month's other expenses (not on Amazon's statements) for the P&L sheet. It changes
 * nothing on Amazon. Same rule as the costs: the client from its own login, or its account lead or an admin in the preview.
 */
export async function POST(req: NextRequest) {
  const { viewer } = await clientViewer(req.nextUrl.searchParams.get('as'));
  if (!viewer || viewer.client.reportsOnly) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Check the amounts.' }, { status: 400 });
  try {
    const account = (await accountsOf(viewer.client.id, viewer.regions)).find((a) => a.id === p.data.account);
    if (!account || account.kind !== 'seller') return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    const rows: { month: string; amount: number | null; note?: string | null }[] = [];
    for (const e of p.data.expenses) {
      const r = readCost(e.amount);
      if (!r.ok) return NextResponse.json({ error: `The amount for ${e.month} is not a number.` }, { status: 400 });
      rows.push({ month: e.month, amount: r.value, note: e.note });
    }
    const saved = await saveExpenses(account.id, rows, `${viewer.name || viewer.client.name}${viewer.preview ? ' (Backbone)' : ''}`);
    return NextResponse.json({ data: { saved } });
  } catch (e) {
    console.error('client amazon expenses', (e as Error).message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
