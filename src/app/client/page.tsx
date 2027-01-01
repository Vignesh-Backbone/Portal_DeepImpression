import { syncTaskWork } from '@/lib/clientWorkAuto';
import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, ArrowUpRight, BarChart3, LineChart, Trophy } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { clientViewer, dashboardsFor } from '@/lib/clientPortal/access';
import { byRegion, inRegions, regionOfCurrency } from '@/lib/clientPortal/dashboards';
import { loadKamHome } from '@/lib/kamHomeData';
import { KINDS, dayName, money, summarise, type Kind } from '@/lib/clientWork';
import { SignOutButton } from './SignOutButton';
import { BrandHome } from './BrandHome';
import { brandViewer } from '@/lib/clientPortal/brandViewer';
import { Message } from './Frame';
import { GuestSpotlight } from '@/components/dashboard/SpotCard';
import { clientSpotlight } from '@/lib/spotlightServer';
import { dailyLog, windowStart } from '@/lib/clientDaily';
import { isClosed } from '@/lib/brandCases';
import { istToday } from '@/lib/retail/server';
import { clientRow, clientTotals, type ClientPoRow } from '@/lib/flipkartPo/rules';
import { factsOf } from '@/lib/flipkartPo/server';
import { publishedReportsOf } from '@/lib/clientReports/server';

export const dynamic = 'force-dynamic';

const hello = () => { const h = (new Date().getUTCHours() + 5.5) % 24; return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const CHIP: Record<string, string> = { MONEY_SAVED: 'bg-emerald-50 text-emerald-700', EXTRA_SALES: 'bg-indigo-50 text-[#2B246D]', ADS_IMPROVED: 'bg-amber-50 text-amber-800', KEPT_RUNNING: 'bg-sky-50 text-sky-800' };

function Spark({ values }: { values: number[] }) {
  const max = Math.max(...values, 1), w = 100 / Math.max(values.length, 1);
  return <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="h-12 w-full" role="img" aria-label="Sales in the last 14 days">{values.map((v, i) => <rect key={i} x={i * w + 0.8} y={28 - (v / max) * 26} width={w - 1.6} height={Math.max((v / max) * 26, 0.6)} rx={0.6} fill="#2B246D" opacity={i === values.length - 1 ? 1 : 0.35 + 0.5 * (i / values.length)} />)}</svg>;
}

/** A client's home: where the brand stands this month, what Backbone won for it, and the way into each page. */
export default async function ClientHome(props: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await props.searchParams;
  // a brand login of a dashboards-only brand (HAMMER) has no client record: it gets its one dashboard
  const brand = await brandViewer();
  if (brand) return <BrandHome viewer={brand} />;
  const { viewer, error } = await clientViewer(as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. A client's account lead or an admin can preview it from that client's profile." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;

  const { client } = viewer;
  const all = inRegions(dashboardsFor(client.names), viewer.regions);
  // the brand's own full dashboard takes the second card; any other report is listed further down
  // a brand with one full report (boAt) has its card open that report straight away, with no page in between
  const full = all.find((d) => d.key.startsWith('market-')) ?? (all.length === 1 ? all[0] : null);
  // a brand with one full dashboard per country (Salpido: India, UAE) has them side by side, a card each (Vineeth, 1 Jan 2027)
  const market = all.filter((d) => d.key.startsWith('market-'));
  const perCountry = market.length > 1 && market.every((d) => !!d.region) && new Set(market.map((d) => d.region)).size === market.length;
  const fulls = perCountry ? market : full ? [full] : [];
  const dashboards = all.filter((d) => !fulls.includes(d));
  // one login, several countries (Double Horse: India and UAE): the dashboards are grouped by country and take the second card
  const groups = byRegion(dashboards), countries = groups.filter((g) => g.region);
  const q = viewer.preview ? `?as=${encodeURIComponent(client.id)}` : '';
  const logo = client.logoUrl && (client.logoUrl.startsWith('/') || client.logoUrl.startsWith('https://')) ? client.logoUrl : null;
  if (client.reportsOnly) {
    // Reports only (Bharat Roots): the published P&L and nothing else. None of the other figures are even loaded.
    const [reports, manager, spot] = await Promise.all([publishedReportsOf(client), prisma.client.findUnique({ where: { id: client.id }, select: { accountLead: { select: { name: true } } } }), clientSpotlight(new Date(), client.id)]);
    const who = viewer.preview ? client.name : viewer.name.split(' ')[0] || client.name;
    const month = (m: string | null) => m ? new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : null;
    return (
      <>
        {viewer.preview && <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">Preview: this is what {client.name} sees after signing in. <Link href={`/clients/${client.id}`} className="underline">Back to the client&apos;s profile</Link></div>}
        <header className="border-b border-gray-200 bg-white">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <Image src="/branding/logo-primary.svg" alt="Backbone" width={120} height={28} className="h-7 w-auto" unoptimized />
              <span className="h-6 w-px bg-gray-200" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {logo ? <img src={logo} alt={client.name} className="h-8 w-auto max-w-[120px] object-contain" /> : <span className="text-sm font-semibold text-gray-800">{client.name}</span>}
            </div>
            <div className="flex items-center gap-3">{!viewer.preview && <span className="hidden text-sm text-gray-500 sm:inline">{viewer.name}</span>}{!viewer.preview && <SignOutButton />}</div>
          </div>
        </header>
        {/* the same greeting card every client sees: the year-end wish and countdown, and days the team is off */}
        <div className="mx-auto max-w-5xl px-4 pt-6 empty:hidden sm:px-6"><GuestSpotlight firstName={who} items={spot} /></div>
        <section className="bg-gradient-to-br from-[#1E1850] via-[#2B246D] to-[#4B3FB5] text-white">
          <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-12">
            <p className="text-sm text-indigo-200">{hello()}, {who}</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">{client.name} <span className="text-indigo-300">×</span> Backbone</h1>
            <p className="mt-2 max-w-xl text-sm text-indigo-100/90">{reports.length ? 'Your profit and loss report, updated by your Backbone team every month.' : 'Your profit and loss report will show up here as soon as your Backbone team publishes it.'}</p>
          </div>
        </section>
        <main className="mx-auto max-w-5xl px-4 pb-12 sm:px-6">
          <div className="-mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            {reports.map((r) => (
              <a key={r.id} href={`/client/report/${r.id}${q}`} target="_blank" rel="noopener" className="group rounded-2xl border border-gray-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-[#2B246D]/40 hover:shadow-md">
                <div className="flex items-center justify-between"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#2B246D]/10 text-[#2B246D]"><LineChart className="h-5 w-5" /></span><ArrowUpRight className="h-4 w-4 text-gray-400 transition group-hover:text-[#2B246D]" /></div>
                <p className="mt-4 text-lg font-semibold text-gray-900">{r.title}</p>
                <p className="mt-1 text-sm text-gray-600">{month(r.dataUpTo) ? `Data up to ${month(r.dataUpTo)}. ` : ''}Opens in a new tab.</p>
              </a>
            ))}
            {!reports.length && <div className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-600 shadow-sm">Nothing has been published yet.</div>}
          </div>
          <div className="mt-10 rounded-2xl bg-white p-5 text-sm text-gray-600 ring-1 ring-gray-200">
            {manager?.accountLead?.name ? <>Your account manager is <span className="font-semibold text-gray-900">{manager.accountLead.name}</span>. </> : null}Questions about anything here? Reply to your account manager, or write to <a href="mailto:info@backboneindia.com" className="text-[#2B246D] underline">info@backboneindia.com</a>.
          </div>
        </main>
      </>
    );
  }
  await syncTaskWork(client.id);
  const [home, wins, lead] = await Promise.all([
    client.names.length ? loadKamHome({ all: false, names: client.names }).catch(() => null) : null,
    prisma.clientWork.findMany({ where: { clientId: client.id, status: 'APPROVED' }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 2000,
      select: { id: true, date: true, title: true, team: true, job: true, count: true, minutes: true, kind: true, amount: true, currency: true, how: true, proofUrl: true, doneByName: true } }),
    prisma.client.findUnique({ where: { id: client.id }, select: { accountLead: { select: { name: true } } } }),
  ]);
  // the last 7 days of work and the brand's shared cases, for "This week at Backbone"
  const weekFrom = windowStart(7), weekSince = new Date(Date.now() - 8 * 864e5);
  const [weekWork, caseRows] = await Promise.all([
    prisma.clientWork.findMany({ where: { clientId: client.id, status: 'APPROVED', date: { gte: weekFrom } }, take: 300, select: { date: true, title: true, team: true, doneByName: true } }),
    prisma.brandCase.findMany({ where: { clientId: client.id, showClient: true }, take: 300, select: { caseId: true, platform: true, subject: true, status: true, createdAt: true, resolvedAt: true, updatedAt: true, updates: true } }),
  ]);
  const week = dailyLog(weekWork, caseRows.filter((c) => c.createdAt >= weekSince || c.updatedAt >= weekSince), weekFrom);
  const weekItems = week.flatMap((d) => d.items.map((i) => ({ ...i, day: d.day })));
  const openCases = caseRows.filter((c) => !isClosed(c.status)).length, waitingYou = caseRows.filter((c) => c.status === 'WAITING_BRAND').length;
  const brands = inRegions((home?.brands ?? []).map((b) => ({ ...b, region: regionOfCurrency(b.currency) })), viewer.regions), s = summarise(wins);
  // one currency only: adding rupees to dirhams would be a wrong number
  const cur = brands[0]?.currency, same = brands.filter((b) => b.currency === cur);
  const sales = same.reduce((n, b) => n + b.revenue, 0), spark = same.length ? same[0].spark.map((_, i) => same.reduce((n, b) => n + (b.spark[i] ?? 0), 0)) : [];
  const change = same.length === 1 ? same[0].revenueChange : null;
  const first = viewer.preview ? client.name : viewer.name.split(' ')[0] || client.name;
  const stats = [
    ...(same.length ? [{ label: 'Sales this month', value: money(sales, cur!), sub: change != null && Number.isFinite(change) ? `${change >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(change * 100))}% on the same days last month` : same.length < brands.length ? `${same.map((b) => b.name).join(', ')}` : 'so far' }] : []),
    ...(s.saved > 0 ? [{ label: 'Saved for you', value: money(s.saved, s.currency), sub: 'claims, fees and wasted ad spend' }] : []),
    ...(s.sales > 0 ? [{ label: 'Extra sales won', value: money(s.sales, s.currency), sub: 'from work we finished' }] : []),
    ...(s.jobs > 0 ? [{ label: 'Jobs finished for you', value: String(s.jobs), sub: `by ${s.people} ${s.people === 1 ? 'person' : 'people'} on your team` }] : []),
  ].slice(0, 3);
  const latest = wins.slice(0, 3);
  // Flipkart Minutes and Blinkit POs from the PO to the payment, for a client that sells on POs: the same figures as its
  // Orders page. Vineeth, 24 Dec 2026: "i cant see the PO to payment session in srikrishna Sweets client dashboard".
  const today = istToday();
  const po = client.orders ? clientTotals((await prisma.flipkartPo.findMany({ where: { clientId: client.id }, orderBy: { poDate: 'desc' }, take: 500 })).map((p) => clientRow(factsOf(p), today)).filter((r): r is ClientPoRow => !!r)) : null;
  const spot = await clientSpotlight(new Date(), client.id);
  const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

  return (
    <>
      {viewer.preview && <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">Preview: this is what {client.name} sees after signing in. <Link href={`/clients/${client.id}`} className="underline">Back to the client&apos;s profile</Link></div>}
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Image src="/branding/logo-primary.svg" alt="Backbone" width={120} height={28} className="h-7 w-auto" unoptimized />
            <span className="h-6 w-px bg-gray-200" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo ? <img src={logo} alt={client.name} className="h-8 w-auto max-w-[120px] object-contain" /> : <span className="text-sm font-semibold text-gray-800">{client.name}</span>}
          </div>
          <div className="flex items-center gap-3">{!viewer.preview && <span className="hidden text-sm text-gray-500 sm:inline">{viewer.name}</span>}{!viewer.preview && <SignOutButton />}</div>
        </div>
      </header>

      {/* The slot at the top: the season's greeting, then events Backbone marked for clients and the days the team is off */}
      <div className="mx-auto max-w-5xl px-4 pt-6 empty:hidden sm:px-6"><GuestSpotlight firstName={first} items={spot} /></div>

      <section className="bg-gradient-to-br from-[#1E1850] via-[#2B246D] to-[#4B3FB5] text-white">
        <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-12">
          <p className="text-sm text-indigo-200">{hello()}, {first}</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">{client.name} <span className="text-indigo-300">×</span> Backbone</h1>
          <p className="mt-2 max-w-xl text-sm text-indigo-100/90">{stats.length ? 'Here is where your brand stands today, and what we have won for you so far.' : 'Your numbers and your wins will show up here as your Backbone team gets going.'}</p>
          {stats.length > 0 && (
            <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {stats.map((t) => <div key={t.label} className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15 backdrop-blur"><p className="text-[11px] uppercase tracking-wider text-indigo-200">{t.label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{t.value}</p><p className="mt-0.5 text-xs text-indigo-100/80">{t.sub}</p></div>)}
            </div>
          )}
        </div>
      </section>

      <main className="mx-auto max-w-5xl px-4 pb-12 sm:px-6">
        <div className={`-mt-6 grid grid-cols-1 gap-4 ${fulls.length > 1 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
          <Link href={`/client/work${q}`} className="group rounded-2xl border border-gray-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-[#2B246D]/40 hover:shadow-md">
            <div className="flex items-center justify-between"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><Trophy className="h-5 w-5" /></span><ArrowRight className="h-4 w-4 text-gray-400 transition group-hover:translate-x-1 group-hover:text-[#2B246D]" /></div>
            <p className="mt-4 text-lg font-semibold text-gray-900">Your wins with Backbone</p>
            <p className="mt-1 text-sm text-gray-600">{s.jobs > 0 ? `${s.jobs} ${s.jobs === 1 ? 'win' : 'wins'} so far${s.saved + s.sales > 0 ? `, worth ${money(s.saved + s.sales, s.currency)} to you` : ''}. See each one, who did it and the proof.` : 'Money saved, sales gained and problems solved for you, each with proof. Your first wins will appear here soon.'}</p>
          </Link>
          {fulls.length ? fulls.map((full) => (
            <a key={full.key} href={`/api/client/dashboard/${full.key}${q}`} target="_blank" rel="noopener" className="group rounded-2xl border border-gray-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-[#2B246D]/40 hover:shadow-md">
              <div className="flex items-center justify-between"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#2B246D]/10 text-[#2B246D]"><LineChart className="h-5 w-5" /></span><ArrowUpRight className="h-4 w-4 text-gray-400 transition group-hover:text-[#2B246D]" /></div>
              <p className="mt-4 text-lg font-semibold text-gray-900">{fulls.length > 1 ? full.label.split(' · ').pop() : full.key.startsWith('market-') ? full.label : `Sales and ads · ${full.label}`}</p>
              <p className="mt-1 text-sm text-gray-600">Sales, profit, advertising, stock and returns across your marketplaces, with date filters. Opens in a new tab.</p>
              {fulls.length === 1 && spark.length > 1 && <div className="mt-3"><Spark values={spark} /></div>}
            </a>
          )) : countries.length > 0 ? (
            <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#2B246D]/10 text-[#2B246D]"><LineChart className="h-5 w-5" /></span></div>
              <p className="mt-4 text-lg font-semibold text-gray-900">Your dashboards · {countries.map((g) => g.region).join(' and ')}</p>
              <div className="mt-3 space-y-3">
                {countries.map((g) => (
                  <div key={g.region}>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{g.region}</p>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {g.items.map((d) => (
                        <a key={d.key} href={`/api/client/dashboard/${d.key}${q}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-[#2B246D] transition hover:border-[#2B246D]/40 hover:bg-[#2B246D]/5">
                          {d.label} <ArrowUpRight className="h-3.5 w-3.5" />
                        </a>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <Link href={`/client/data${q}`} className="group rounded-2xl border border-gray-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-[#2B246D]/40 hover:shadow-md">
              <div className="flex items-center justify-between"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#2B246D]/10 text-[#2B246D]"><LineChart className="h-5 w-5" /></span><ArrowRight className="h-4 w-4 text-gray-400 transition group-hover:translate-x-1 group-hover:text-[#2B246D]" /></div>
              <p className="mt-4 text-lg font-semibold text-gray-900">Sales and ads</p>
              {spark.length > 1 ? <><p className="mt-1 text-sm text-gray-600">Your last {spark.length} days of sales. Open for marketplaces, ad spend and ad cost.</p><div className="mt-3"><Spark values={spark} /></div></> : <p className="mt-1 text-sm text-gray-600">Sales, units, ad spend and ad cost by marketplace, against last month.</p>}
            </Link>
          )}
        </div>

        {client.amazon && (
          <Link href={`/client/amazon${q}`} className="group mt-4 flex items-center justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-[#2B246D]/40 hover:shadow-md">
            <span><span className="block text-lg font-semibold text-gray-900">Amazon</span><span className="mt-1 block text-sm text-gray-600">Your sales, orders, returns and products, straight from your Amazon account and refreshed every day. Each table can be downloaded.</span></span>
            <ArrowRight className="h-4 w-4 shrink-0 text-gray-400 transition group-hover:translate-x-1 group-hover:text-[#2B246D]" />
          </Link>
        )}

        {po && (<>
          <div className="mt-10 flex items-baseline justify-between"><h2 className="text-sm font-semibold text-gray-900">Purchase orders to payment</h2><Link href={`/client/orders${q}`} className="text-sm text-[#2B246D] hover:underline">See every order</Link></div>
          <Link href={`/client/orders${q}`} className="mt-3 block rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-[#2B246D]/40 hover:shadow-md">
            <ol className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
              {([['Ordered', rupees(po.poValue), `${po.pos} purchase order${po.pos === 1 ? '' : 's'}`], ['Invoiced', rupees(po.invoiced), 'against the POs'], ['Received by the marketplace', rupees(po.grnValue), 'GRN value'], ['Paid to you', rupees(po.received), 'so far'], ['Pending', rupees(po.pending), 'on received goods'], ['Overdue', rupees(po.overdue), 'past the due date']] as const).map(([l, v, sub], i) => (
                <li key={l} className={i > 0 ? 'lg:border-l lg:border-gray-100 lg:pl-4' : ''}>
                  <p className="text-[11px] uppercase tracking-wider text-gray-500">{i < 4 ? `${i + 1}. ` : ''}{l}</p>
                  <p className={`mt-1 text-xl font-semibold tabular-nums ${i === 5 && po.overdue > 0 ? 'text-red-600' : 'text-gray-900'}`}>{v}</p>
                  <p className="text-xs text-gray-500">{sub}</p>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-sm text-gray-600">{po.pos ? 'Your Blinkit, Flipkart Minutes and First Club orders: each PO, its delivery, the GRN, the payment due date and every payment received.' : 'Your Blinkit, Flipkart Minutes and First Club purchase orders will show here from the first one: the PO, its delivery, the GRN, the payment due date and every payment received.'}</p>
          </Link>
        </>)}

        <div className="mt-10 flex items-baseline justify-between"><h2 className="text-sm font-semibold text-gray-900">This week at Backbone</h2><Link href={`/client/daily${q}`} className="text-sm text-[#2B246D] hover:underline">Day by day</Link></div>
        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-2xl border border-gray-200 bg-white px-5 py-2 lg:col-span-2">
            {weekItems.length ? <ul className="divide-y divide-gray-100">{weekItems.slice(0, 8).map((i, k) => <li key={k} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3"><span className="w-14 shrink-0 text-xs text-gray-500">{dayName(i.day)}</span><span className="min-w-[200px] flex-1 text-sm text-gray-900">{i.title}</span><span className="text-xs text-gray-500">{i.kind === 'case' ? 'Case' : i.detail}</span></li>)}</ul>
              : <p className="py-3 text-sm text-gray-600">Your team&apos;s work for this week will show here as it is logged.</p>}
            {weekItems.length > 8 ? <p className="pb-2 text-xs text-gray-500">and {weekItems.length - 8} more this week</p> : null}
          </div>
          <Link href={`/client/cases${q}`} className="rounded-2xl border border-gray-200 bg-white p-5 hover:border-[#2B246D]/40">
            <p className="text-[11px] uppercase tracking-wider text-gray-500">Cases with the marketplaces</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-gray-900">{openCases}</p>
            <p className="mt-0.5 text-sm text-gray-600">open{waitingYou ? ` · ${waitingYou} waiting on you` : ''}</p>
            <p className="mt-3 text-xs text-[#2B246D]">See every case and its updates</p>
          </Link>
        </div>

        {latest.length > 0 && <>
          <div className="mt-10 flex items-baseline justify-between"><h2 className="text-sm font-semibold text-gray-900">Latest wins</h2><Link href={`/client/work${q}`} className="text-sm text-[#2B246D] hover:underline">See all</Link></div>
          <ul className="mt-3 divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white px-5">
            {latest.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3.5"><span className="w-14 shrink-0 text-xs text-gray-500">{dayName(e.date)}</span><span className="min-w-[200px] flex-1 text-sm text-gray-900">{e.title}</span><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${CHIP[e.kind] ?? 'bg-gray-100 text-gray-700'}`}>{KINDS[e.kind as Kind] ?? e.kind}</span>{e.amount ? <span className="text-sm font-semibold tabular-nums text-emerald-700">{money(e.amount, e.currency)}</span> : null}</li>)}
          </ul>
        </>}

        {dashboards.length > 0 && <>
          {groups.map((g) => (<div key={g.region ?? 'other'}>
          <h2 className="mt-10 text-sm font-semibold text-gray-900">{g.region ? `${g.region} · full reports` : 'Full reports'}</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {g.items.map((d) => (
              <a key={d.key} href={`/api/client/dashboard/${d.key}${q}`} target="_blank" rel="noopener" className="group flex items-start gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-[#2B246D]/40 hover:shadow-md">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2B246D]/10 text-[#2B246D]"><BarChart3 className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1"><span className="block text-base font-semibold text-gray-900">{d.label}</span><span className="mt-0.5 block text-sm text-gray-600">{d.about ?? 'Opens in a new tab.'}</span></span>
                <ArrowUpRight className="h-4 w-4 text-gray-400 group-hover:text-[#2B246D]" />
              </a>
            ))}
          </div>
          </div>))}
        </>}

        <div className="mt-10 rounded-2xl bg-white p-5 text-sm text-gray-600 ring-1 ring-gray-200">
          {lead?.accountLead?.name ? <>Your account manager is <span className="font-semibold text-gray-900">{lead.accountLead.name}</span>. </> : null}Questions about anything here? Reply to your account manager, or write to <a href="mailto:info@backboneindia.com" className="text-[#2B246D] underline">info@backboneindia.com</a>.
        </div>
      </main>
    </>
  );
}
