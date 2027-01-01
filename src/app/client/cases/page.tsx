import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { clientViewer } from '@/lib/clientPortal/access';
import { CASE_STATUS_TEXT, ageDays, caseSummary, clientUpdates, isClosed, type CaseStatus, type CaseUpdate } from '@/lib/brandCases';
import { Frame, Message } from '../Frame';
import { AskUpdate } from '../AskUpdate';

export const dynamic = 'force-dynamic';

const TONE: Record<string, string> = { OPEN: 'bg-sky-50 text-sky-800', WAITING_MARKETPLACE: 'bg-amber-50 text-amber-800', WAITING_BRAND: 'bg-orange-50 text-orange-800', RESOLVED: 'bg-emerald-50 text-emerald-700', CLOSED: 'bg-gray-100 text-gray-700' };
const day = (d: Date | string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** The marketplace cases Backbone raised for this brand, with the updates shared with the brand. Never internal notes. */
export default async function ClientCasesPage(props: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await props.searchParams;
  const { viewer, error } = await clientViewer(as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. A client's account lead or an admin can preview it from that client's profile." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;

  const rows = await prisma.brandCase.findMany({ where: { clientId: viewer.client.id, showClient: true }, orderBy: { createdAt: 'desc' }, take: 300,
    select: { id: true, brand: true, platform: true, caseId: true, subject: true, status: true, createdAt: true, resolvedAt: true, updates: true } });
  const s = caseSummary(rows), open = rows.filter((r) => !isClosed(r.status)), done = rows.filter((r) => isClosed(r.status));

  const List = ({ items }: { items: typeof rows }) => (
    <div className="mt-3 flex flex-col gap-3">
      {items.map((c) => {
        const ups = clientUpdates((c.updates as unknown as CaseUpdate[]) ?? []);
        return (
          <div key={c.id} className="rounded-xl border border-gray-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold text-gray-900">{c.caseId}</span>
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{c.platform}</span>
              {c.brand ? <span className="text-sm text-gray-700">{c.brand}</span> : null}
              <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-medium ${TONE[c.status] ?? TONE.OPEN}`}>{CASE_STATUS_TEXT[c.status as CaseStatus] ?? c.status}</span>
            </div>
            <p className="mt-1 text-sm text-gray-800">{c.subject}</p>
            <p className="mt-1 text-xs text-gray-500">Raised {day(c.createdAt)} · {ageDays(c.createdAt, c.resolvedAt)} days{c.resolvedAt ? ` · resolved ${day(c.resolvedAt)}` : ' open'}</p>
            {ups.length ? <ol className="mt-2 border-l-2 border-gray-200 pl-3">{ups.map((u, i) => <li key={i} className="text-sm text-gray-700"><span className="text-xs text-gray-500">{day(u.at)}</span> · {u.text}</li>)}</ol> : null}
          </div>
        );
      })}
    </div>
  );

  return (
    <Frame viewer={viewer} at="cases">
      <h1 className="text-2xl font-semibold text-[#2B246D]">Cases with the marketplaces</h1>
      <p className="mt-1 text-sm text-gray-600">Every case your Backbone team raised with Amazon, Noon, Flipkart and others for your brand, and where it stands.</p>
      <AskUpdate about="Marketplace cases" preview={viewer.preview} />
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([['Open', s.open], ['Waiting on you', s.waitingBrand], ['Open over 7 days', s.over7], ['Resolved, last 30 days', s.resolved30]] as [string, number][]).map(([l, v]) => (
          <div key={l} className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-[11px] uppercase tracking-wider text-gray-500">{l}</p><p className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">{v}</p></div>
        ))}
      </div>
      {!rows.length ? <p className="mt-6 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">No cases have been raised for your brand yet.</p> : <>
        {open.length ? <><h2 className="mt-8 text-lg font-semibold text-gray-900">Open ({open.length})</h2><List items={open} /></> : null}
        {done.length ? <><h2 className="mt-8 text-lg font-semibold text-gray-900">Resolved ({done.length})</h2><List items={done} /></> : null}
      </>}
    </Frame>
  );
}
