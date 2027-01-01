import { syncTaskWork } from '@/lib/clientWorkAuto';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { clientViewer } from '@/lib/clientPortal/access';
import { dailyLog, windowStart } from '@/lib/clientDaily';
import { Frame, Message } from '../Frame';
import { AskUpdate } from '../AskUpdate';

export const dynamic = 'force-dynamic';

const DAYS = 60;
const TAG: Record<string, string> = { ACCOUNT: 'bg-indigo-50 text-[#2B246D]', OPERATIONS: 'bg-sky-50 text-sky-800', CREATIVE: 'bg-fuchsia-50 text-fuchsia-800', WAREHOUSE: 'bg-amber-50 text-amber-800' };
const long = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** What the Backbone team did for this client, day by day, over the last 60 days. */
export default async function ClientDailyPage(props: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await props.searchParams;
  const { viewer, error } = await clientViewer(as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. Open a client's view from Client dashboards." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;

  const from = windowStart(DAYS), since = new Date(Date.now() - (DAYS + 1) * 864e5);
  await syncTaskWork(viewer.client.id);
  const [work, cases] = await Promise.all([
    prisma.clientWork.findMany({ where: { clientId: viewer.client.id, status: 'APPROVED', date: { gte: from } }, orderBy: { date: 'desc' }, take: 1000, select: { date: true, title: true, team: true, doneByName: true } }),
    prisma.brandCase.findMany({ where: { clientId: viewer.client.id, showClient: true, OR: [{ createdAt: { gte: since } }, { updatedAt: { gte: since } }] }, take: 300,
      select: { caseId: true, platform: true, subject: true, status: true, createdAt: true, resolvedAt: true, updates: true } }),
  ]);
  const log = dailyLog(work, cases, from);
  const items = log.reduce((n, d) => n + d.items.length, 0);

  return (
    <Frame viewer={viewer} at="daily">
      <h1 className="text-2xl font-semibold text-[#2B246D]">Daily work</h1>
      <p className="mt-1 text-sm text-gray-600">What your Backbone team did for {viewer.client.name}, day by day: account work, listings, ads, creatives, warehouse and the cases we work with the marketplaces. Last {DAYS} days.</p>
      <AskUpdate about="Daily work" preview={viewer.preview} />
      {!log.length ? <p className="mt-6 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">Your team&apos;s work will appear here day by day as it is logged.</p> : <>
        <p className="mt-4 text-sm text-gray-700"><span className="font-semibold">{items}</span> {items === 1 ? 'thing' : 'things'} done on <span className="font-semibold">{log.length}</span> {log.length === 1 ? 'day' : 'days'}.</p>
        <div className="mt-4 flex flex-col gap-4">
          {log.map((d) => (
            <section key={d.day} className="rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-[#2B246D]">{long(d.day)}</h2>
              <ul className="mt-2 divide-y divide-gray-100">
                {d.items.map((i, k) => (
                  <li key={k} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2">
                    <span className={`mt-0.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${TAG[i.team] ?? 'bg-gray-100 text-gray-700'}`}>{i.kind === 'case' ? 'Case' : i.detail}</span>
                    <div className="min-w-[220px] flex-1"><p className="text-sm text-gray-900">{i.title}</p><p className="text-xs text-gray-500">{i.kind === 'case' ? i.detail : ''}{i.kind === 'case' && i.who ? ' · ' : ''}{i.who ?? ''}</p></div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </>}
    </Frame>
  );
}
