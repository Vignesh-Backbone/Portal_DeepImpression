import { syncTaskWork } from '@/lib/clientWorkAuto';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { clientViewer } from '@/lib/clientPortal/access';
import { KINDS, TEAMS, dayName, hours, money, monthName, summarise, type Kind, type Team } from '@/lib/clientWork';
import { Frame, Message } from '../Frame';
import { AskUpdate } from '../AskUpdate';

export const dynamic = 'force-dynamic';

const CHIP: Record<string, string> = { MONEY_SAVED: 'bg-emerald-50 text-emerald-700', EXTRA_SALES: 'bg-indigo-50 text-[#2B246D]', ADS_IMPROVED: 'bg-amber-50 text-amber-800', KEPT_RUNNING: 'bg-sky-50 text-sky-800' };
const safe = (u: string | null) => (u && /^https:\/\//i.test(u) ? u : null);

/** What Backbone did for this client, and what it was worth: approved entries only, newest first, back to the first one. */
export default async function ClientWorkPage(props: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await props.searchParams;
  const { viewer, error } = await clientViewer(as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. A client's account lead or an admin can preview it from that client's profile." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;

  await syncTaskWork(viewer.client.id);
  const rows = await prisma.clientWork.findMany({
    where: { clientId: viewer.client.id, status: 'APPROVED' }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 2000,
    select: { id: true, date: true, title: true, team: true, job: true, count: true, minutes: true, kind: true, amount: true, currency: true, how: true, proofUrl: true, doneByName: true },
  });
  const s = summarise(rows);
  const tiles = [
    { label: 'Money saved', value: money(s.saved, s.currency), sub: 'claims recovered, fees avoided, wasted ad spend cut', good: s.saved > 0 },
    { label: 'Extra sales', value: money(s.sales, s.currency), sub: 'from launches, deals and listings we fixed', good: s.sales > 0 },
    { label: 'Ads improved', value: `${s.adsImproved} ${s.adsImproved === 1 ? 'change' : 'changes'}`, sub: 'campaigns reworked and waste removed', good: false },
    { label: 'Work done', value: `${s.jobs} ${s.jobs === 1 ? 'job' : 'jobs'}`, sub: `${s.minutes ? `${hours(s.minutes)} by ` : ''}${s.people} ${s.people === 1 ? 'person' : 'people'}`, good: false },
  ];
  return (
    <Frame viewer={viewer} at="work">
      <h1 className="text-2xl font-semibold text-[#2B246D]">Your wins with Backbone</h1>
      <p className="mt-1 text-sm text-gray-600">{s.since ? `Since ${dayName(s.since)} ${s.since.slice(0, 4)}. Each entry shows who did it, the proof, and how the value was worked out.` : 'Every win we deliver for you is listed here with what it was worth.'}</p>
      <AskUpdate about="Work and wins" preview={viewer.preview} />

      {rows.length === 0 ? <p className="mt-6 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">Your first wins will appear here soon. Your Backbone team adds each one as it is delivered.</p> : <>
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((t) => <div key={t.label} className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-[11px] uppercase tracking-wider text-gray-500">{t.label}</p><p className={`mt-1 text-2xl font-semibold tabular-nums ${t.good ? 'text-emerald-700' : 'text-gray-900'}`}>{t.value}</p><p className="mt-0.5 text-xs text-gray-500">{t.sub}</p></div>)}
        </div>
        {s.otherCurrency > 0 && <p className="mt-2 text-xs text-gray-500">Totals are in {s.currency}. {s.otherCurrency} {s.otherCurrency === 1 ? 'entry in another currency is' : 'entries in another currency are'} listed below but not added in.</p>}

        <h2 className="mt-8 text-sm font-semibold text-gray-900">By team</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {s.teams.map((t) => <div key={t.team} className="rounded-xl border border-gray-200 bg-white p-4"><h3 className="text-sm font-semibold text-gray-900">{t.label}</h3>
            <ul className="mt-2 divide-y divide-gray-100 text-sm">{t.jobs.map((j) => <li key={j.job} className="flex justify-between gap-3 py-1.5"><span className="text-gray-700">{j.job}</span><span className="font-semibold tabular-nums">{j.count}</span></li>)}</ul></div>)}
        </div>

        <h2 className="mt-8 text-sm font-semibold text-gray-900">History</h2>
        <div className="mt-3 rounded-xl border border-gray-200 bg-white px-4 py-2">
          {s.months.map((m) => (
            <section key={m.month} className="py-3">
              <p className="text-sm font-semibold text-[#2B246D]">{monthName(m.month)}{m.saved > 0 && <span className="font-normal text-gray-600"> · saved {money(m.saved, s.currency)}</span>}{m.sales > 0 && <span className="font-normal text-gray-600"> · extra sales {money(m.sales, s.currency)}</span>}</p>
              <ul className="mt-1 divide-y divide-gray-100">
                {m.entries.map((e) => { const proof = safe(e.proofUrl); return (
                  <li key={e.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-3">
                    <span className="w-14 shrink-0 pt-0.5 text-xs text-gray-500">{dayName(e.date)}</span>
                    <div className="min-w-[220px] flex-1">
                      <p className="text-sm text-gray-900">{e.title}</p>
                      <p className="mt-0.5 text-xs text-gray-500">{TEAMS[e.team as Team] ?? e.team} · {e.doneByName}{proof && <> · <a href={proof} target="_blank" rel="noopener noreferrer" className="text-[#2B246D] underline">proof</a></>}</p>
                      {e.how && <p className="mt-0.5 text-xs text-gray-500">{e.how}</p>}
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${CHIP[e.kind] ?? 'bg-gray-100 text-gray-700'}`}>{KINDS[e.kind as Kind] ?? e.kind}</span>
                    <span className={`w-28 text-right text-sm tabular-nums ${e.amount ? 'font-semibold text-emerald-700' : 'text-gray-400'}`}>{e.amount ? money(e.amount, e.currency) : '—'}</span>
                  </li>); })}
              </ul>
            </section>
          ))}
        </div>
        <p className="mt-4 text-xs text-gray-400">Where a value cannot be measured honestly, the entry is shown as work done with no amount.</p>
      </>}
    </Frame>
  );
}
