import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { AmazonApiError } from '@/lib/amazon/api';
import { totalOf } from '@/lib/amazon/aggregate';
import { buildBudgets, buildPlacements, buildSearchTerms, buildSummary, buildTargets, type ListOptions } from '@/lib/amazon/insights';
import { liveCampaigns, liveTargets } from '@/lib/amazon/live';
import { PLAYBOOK, type Signal } from '@/lib/amazon/playbook';
import { accountHeader, loadRows, oneAccount, previousRange, rangeFor, readableAccounts, ReadError, type ReadableAccount } from '@/lib/amazon/read';
import { addDays } from '@/lib/amazon/rows';
import { dataDayOf } from '@/lib/amazon/reportJobs';

// ── GET /api/amazon/insights/{summary|search-terms|targets|placements|budgets} ──
// Read-only. Only tracked accounts linked to a client the caller may see (admins: every tracked account).
// Money is per account, in the account's own currency: never added across accounts.

const KINDS = ['summary', 'search-terms', 'targets', 'placements', 'budgets'] as const;
type Kind = (typeof KINDS)[number];
const SIGNALS: Signal[] = ['negative_candidate', 'bid_cut', 'bid_raise', 'harvest_candidate', 'budget_capped_winner'];
const SORTS = ['spend', 'sales', 'orders', 'acos', 'clicks'] as const;

function listOptions(req: NextRequest): ListOptions {
  const sp = req.nextUrl.searchParams;
  const sort = sp.get('sort');
  const signal = sp.get('signal');
  if (signal && !SIGNALS.includes(signal as Signal)) throw new ReadError(`signal must be one of ${SIGNALS.join(', ')}`, 400);
  if (sort && !(SORTS as readonly string[]).includes(sort)) throw new ReadError(`sort must be one of ${SORTS.join(', ')}`, 400);
  return {
    minClicks: Number(sp.get('minClicks')) || 0, sort: (sort as ListOptions['sort']) ?? undefined, signal: signal as Signal | null,
    limit: Number(sp.get('limit')) || undefined, campaignId: sp.get('campaignId'), search: sp.get('search'),
  };
}

const adTypeOf = (req: NextRequest) => {
  const t = req.nextUrl.searchParams.get('adType')?.toUpperCase() ?? null;
  if (t && !['SP', 'SB', 'SD'].includes(t)) throw new ReadError('adType must be SP, SB or SD', 400);
  return t;
};

async function summaryFor(a: ReadableAccount, req: NextRequest) {
  const range = rangeFor(req, a);
  const prev = previousRange(range);
  const adType = adTypeOf(req);
  const [rows, before] = await Promise.all([loadRows([a.id], 'CAMPAIGN', range, adType), loadRows([a.id], 'CAMPAIGN', prev, adType)]);
  const head = accountHeader(a);
  return { account: head, range, previousRange: prev, ...buildSummary(rows, before, head.targetAcos) };
}

export async function GET(req: NextRequest, props: { params: Promise<{ kind: string }> }) {
  const { kind } = await props.params;
  if (!KINDS.includes(kind as Kind)) return NextResponse.json({ error: `Unknown report. Use one of ${KINDS.join(', ')}.` }, { status: 404 });
  const { user, error } = await requireAuth();
  if (error) return error;
  const sp = req.nextUrl.searchParams;

  try {
    if (kind === 'summary' && !sp.get('accountId')) {
      // every account of a client (or every account the caller may see), each on its own
      const accounts = await readableAccounts(user, { clientId: sp.get('clientId') });
      const data = await Promise.all(accounts.slice(0, 25).map((a) => summaryFor(a, req)));
      return NextResponse.json({ data, playbook: PLAYBOOK, note: accounts.length > 25 ? `Showing 25 of ${accounts.length} accounts: pass clientId or accountId.` : undefined });
    }

    const account = await oneAccount(user, sp.get('accountId'));
    const head = accountHeader(account);
    if (kind === 'summary') return NextResponse.json({ data: await summaryFor(account, req), playbook: PLAYBOOK });

    const range = rangeFor(req, account);
    const adType = adTypeOf(req);
    const o = listOptions(req);
    const campaignTotals = async () => totalOf(await loadRows([account.id], 'CAMPAIGN', range, adType));

    if (kind === 'search-terms') {
      const [rows, totals] = await Promise.all([loadRows([account.id], 'SEARCH_TERM', range, adType), campaignTotals()]);
      return NextResponse.json({ data: { account: head, range, ...buildSearchTerms(rows, head.targetAcos, totals, o) }, playbook: PLAYBOOK });
    }

    if (kind === 'placements') {
      const rows = await loadRows([account.id], 'PLACEMENT', range, adType);
      return NextResponse.json({ data: { account: head, range, ...buildPlacements(rows, head.targetAcos, o) } });
    }

    if (kind === 'targets') {
      const [rows, totals, live] = await Promise.all([
        loadRows([account.id], 'TARGET', range, adType), campaignTotals(),
        liveTargets(account, { campaignIds: o.campaignId ? [o.campaignId] : undefined }),
      ]);
      const result = buildTargets(rows, live.targets.filter((t) => !adType || t.adType === adType), head.targetAcos, totals, o);
      return NextResponse.json({ data: { account: head, range, ...result, warnings: live.warnings.length ? live.warnings : undefined }, playbook: PLAYBOOK });
    }

    // budgets: live budgets and today's usage, against the last 7 days of spend (or the range given)
    const to = sp.get('to') ?? dataDayOf(account);
    const budgetRange = sp.get('from') ? rangeFor(req, account) : { from: addDays(to, -6), to };
    const days = Math.round((Date.parse(budgetRange.to) - Date.parse(budgetRange.from)) / 86_400_000) + 1;
    const [live, rows] = await Promise.all([liveCampaigns(account), loadRows([account.id], 'CAMPAIGN', budgetRange, adType)]);
    const items = buildBudgets(live.campaigns.filter((c) => !adType || c.adType === adType), rows, days, head.targetAcos);
    return NextResponse.json({ data: { account: head, range: budgetRange, campaigns: items, warnings: live.warnings.length ? live.warnings : undefined }, playbook: PLAYBOOK });
  } catch (e) {
    if (e instanceof ReadError) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof AmazonApiError) return NextResponse.json({ error: e.message }, { status: 502 });
    console.error('amazon insights', kind, (e as Error).message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
