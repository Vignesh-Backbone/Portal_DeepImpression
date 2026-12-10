import { redirect } from 'next/navigation';
import { clientViewer, dashboardsFor } from '@/lib/clientPortal/access';
import { inRegions, regionOfCurrency } from '@/lib/clientPortal/dashboards';
import { loadKamHome } from '@/lib/kamHomeData';
import { money } from '@/lib/clientWork';
import { LOW_COVER_DAYS } from '@/lib/kamHome';
import { Frame, Message } from '../Frame';

export const dynamic = 'force-dynamic';

const pct = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : n >= 9.99 ? 'no ad sales' : `${Math.round(n * 100)}%`);
const change = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : `${n >= 0 ? '+' : ''}${Math.round(n * 100)}% on the same days last month`);
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function Spark({ values }: { values: number[] }) {
  const max = Math.max(...values, 1), w = 100 / Math.max(values.length, 1);
  return <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="h-10 w-full" role="img" aria-label="Sales in the last 14 days">{values.map((v, i) => <rect key={i} x={i * w + 0.6} y={28 - (v / max) * 26} width={w - 1.2} height={Math.max((v / max) * 26, 0.5)} fill="#2B246D" opacity={0.75} />)}</svg>;
}

/** This month's sales and ads for the client's brands, from the same daily figures the Backbone team works from. */
export default async function ClientDataPage(props: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await props.searchParams;
  const { viewer, error } = await clientViewer(as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. A client's account lead or an admin can preview it from that client's profile." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;

  const { client } = viewer, q = viewer.preview ? `?as=${encodeURIComponent(client.id)}` : '';
  const reports = inRegions(dashboardsFor(client.names), viewer.regions);
  const home = client.names.length ? await loadKamHome({ all: false, names: client.names }).catch(() => null) : null;
  const brands = inRegions((home?.brands ?? []).map((b) => ({ ...b, region: regionOfCurrency(b.currency) })), viewer.regions);
  return (
    <Frame viewer={viewer} at="data">
      <h1 className="text-2xl font-semibold text-[#2B246D]">Sales and ads</h1>
      <p className="mt-1 text-sm text-gray-600">This month so far, against the same days last month.</p>

      {reports.length > 0 && <div className="mt-5 flex flex-wrap gap-2">{reports.map((d) => <a key={d.key} href={`/api/client/dashboard/${d.key}${q}`} target="_blank" rel="noopener" className={d.key.startsWith('market-') ? 'rounded-lg bg-[#2B246D] px-4 py-2 text-sm font-medium text-white hover:bg-[#231d5a]' : 'rounded-lg border border-[#2B246D]/30 bg-white px-3 py-2 text-sm font-medium text-[#2B246D] hover:bg-[#2B246D]/5'}>{d.key.startsWith('market-') ? `Open ${d.label.replace(/^Your/, 'your')}` : `Open the full report: ${d.region ? `${d.region} · ` : ''}${d.label}`}</a>)}</div>}

      {brands.length === 0 ? <p className="mt-6 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">{home ? 'Your daily figures are being set up. Your Backbone account manager will let you know when they are ready.' : 'The figures could not be loaded just now. Please try again in a few minutes.'}</p>
        : brands.map((b) => (
          <section key={b.slug} className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-base font-semibold text-gray-900">{b.name}</h2>{b.lastDate && <span className="text-xs text-gray-500">Figures up to {day(b.lastDate)}</span>}</div>
            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div><p className="text-[11px] uppercase tracking-wider text-gray-500">Sales</p><p className="text-xl font-semibold tabular-nums">{money(b.revenue, b.currency)}</p><p className="text-xs text-gray-500">{change(b.revenueChange) ?? `${b.units.toLocaleString('en-IN')} units`}</p></div>
              <div><p className="text-[11px] uppercase tracking-wider text-gray-500">Units</p><p className="text-xl font-semibold tabular-nums">{b.units.toLocaleString('en-IN')}</p></div>
              <div><p className="text-[11px] uppercase tracking-wider text-gray-500">Ad spend</p><p className="text-xl font-semibold tabular-nums">{money(b.adSpend, b.currency)}</p><p className="text-xs text-gray-500">sales from ads {money(b.adSales, b.currency)}</p></div>
              <div><p className="text-[11px] uppercase tracking-wider text-gray-500">Ad cost per sale (ACoS)</p><p className="text-xl font-semibold tabular-nums">{pct(b.acos)}</p><p className="text-xs text-gray-500">this month{b.tacos != null ? ` · ad spend is ${pct(b.tacos)} of all sales` : ''}</p></div>
            </div>
            {b.spark.length > 1 && <div className="mt-4"><p className="text-[11px] uppercase tracking-wider text-gray-500">Sales, last {b.spark.length} days</p><Spark values={b.spark} /></div>}
            {b.platforms.length > 0 && (
              <div className="mt-4 overflow-x-auto"><table className="w-full text-sm">
                <thead><tr className="text-left text-[11px] uppercase tracking-wider text-gray-500"><th className="py-2 pr-3 font-medium">Where</th><th className="py-2 pr-3 text-right font-medium">Sales</th><th className="py-2 pr-3 text-right font-medium">On last month</th><th className="py-2 pr-3 text-right font-medium">Ad spend</th><th className="py-2 text-right font-medium">ACoS, last 7 days</th></tr></thead>
                <tbody>{b.platforms.map((p) => <tr key={p.platform} className="border-t border-gray-100"><td className="py-2 pr-3 text-gray-900">{p.platform}</td><td className="py-2 pr-3 text-right tabular-nums">{money(p.revenue, b.currency)}</td><td className="py-2 pr-3 text-right tabular-nums text-gray-600">{p.revenueChange == null || !Number.isFinite(p.revenueChange) ? '—' : `${p.revenueChange >= 0 ? '+' : ''}${Math.round(p.revenueChange * 100)}%`}</td><td className="py-2 pr-3 text-right tabular-nums">{money(p.adSpend, b.currency)}</td><td className="py-2 text-right tabular-nums">{pct(p.acos)}</td></tr>)}</tbody>
              </table></div>
            )}
            {b.stock.tracked > 0 && (
              <div className="mt-5 border-t border-gray-100 pt-4">
                <p className="text-sm font-semibold text-gray-900">Inventory health</p>
                <p className="text-xs text-gray-500">Days of stock count what is in hand plus what is on the way (in transit, appointments, open POs). {LOW_COVER_DAYS} days or more is healthy.</p>
                <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {([['Healthy', b.stock.healthy, 'text-emerald-700'], [`Under ${LOW_COVER_DAYS} days`, b.stock.low, b.stock.low ? 'text-amber-700' : 'text-gray-900'], ['Out of stock', b.stock.out, b.stock.out ? 'text-red-700' : 'text-gray-900'], ['Over 120 days', b.stock.slow, 'text-gray-900']] as [string, number, string][]).map(([l, v, c]) => <div key={l} className="rounded-lg bg-gray-50 p-3"><p className="text-[11px] uppercase tracking-wider text-gray-500">{l}</p><p className={`text-lg font-semibold tabular-nums ${c}`}>{v}</p></div>)}
                </div>
                {b.stock.lines.some((l) => l.state === 'out' || l.state === 'low') && (
                  <div className="mt-3 overflow-x-auto"><table className="w-full text-sm">
                    <thead><tr className="text-left text-[11px] uppercase tracking-wider text-gray-500"><th className="py-2 pr-3 font-medium">Product</th><th className="py-2 pr-3 font-medium">Where</th><th className="py-2 pr-3 text-right font-medium">In hand</th><th className="py-2 pr-3 text-right font-medium">On the way</th><th className="py-2 pr-3 text-right font-medium">Days of stock</th><th className="py-2 text-right font-medium">Units to send</th></tr></thead>
                    <tbody>{b.stock.lines.filter((l) => l.state === 'out' || l.state === 'low').slice(0, 15).map((l) => <tr key={`${l.platform}|${l.sku}`} className="border-t border-gray-100"><td className="max-w-xs truncate py-2 pr-3 text-gray-900" title={l.product}>{l.product}</td><td className="py-2 pr-3 text-gray-700">{l.platform}</td><td className="py-2 pr-3 text-right tabular-nums">{l.stock.toLocaleString('en-IN')}</td><td className="py-2 pr-3 text-right tabular-nums">{l.inbound ? l.inbound.toLocaleString('en-IN') : '—'}</td><td className={`py-2 pr-3 text-right tabular-nums ${l.state === 'out' ? 'text-red-700' : 'text-amber-700'}`}>{l.state === 'out' ? 'Out' : Math.round(l.coverAll ?? 0)}</td><td className="py-2 text-right tabular-nums">{l.reorder ? l.reorder.toLocaleString('en-IN') : '—'}</td></tr>)}</tbody>
                  </table></div>
                )}
              </div>
            )}
            {b.forecast.rateDays > 0 && (
              <div className="mt-5 border-t border-gray-100 pt-4">
                <p className="text-sm font-semibold text-gray-900">Forecast for {new Date(`${b.forecast.month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</p>
                <p className="text-xs text-gray-500">From today&apos;s daily run rate ({b.forecast.rateUnits.toFixed(1)} units a day){b.forecast.input.growthPct ? `, ${b.forecast.input.growthPct > 0 ? '+' : ''}${b.forecast.input.growthPct}% expected change` : ''}{b.forecast.input.events.length ? ` and ${b.forecast.input.events.length} event${b.forecast.input.events.length === 1 ? '' : 's'}` : ''}.</p>
                <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-3">
                  <div className="rounded-lg bg-gray-50 p-3"><p className="text-[11px] uppercase tracking-wider text-gray-500">Units</p><p className="text-lg font-semibold tabular-nums">{Math.round(b.forecast.units).toLocaleString('en-IN')}</p></div>
                  <div className="rounded-lg bg-gray-50 p-3"><p className="text-[11px] uppercase tracking-wider text-gray-500">Sales</p><p className="text-lg font-semibold tabular-nums">{money(b.forecast.revenue, b.currency)}</p></div>
                  <div className="rounded-lg bg-gray-50 p-3"><p className="text-[11px] uppercase tracking-wider text-gray-500">From events</p><p className="text-lg font-semibold tabular-nums">{Math.round(b.forecast.eventUnits).toLocaleString('en-IN')} units</p></div>
                </div>
                {b.forecast.input.events.length > 0 && <ul className="mt-2 text-sm text-gray-700">{b.forecast.input.events.map((e, i) => <li key={i}>{e.name}: from {day(e.from)} for {e.days} day{e.days === 1 ? '' : 's'}, sales expected {e.spikePct >= 0 ? '+' : ''}{e.spikePct}% on a normal day</li>)}</ul>}
              </div>
            )}
          </section>
        ))}
      <p className="mt-8 text-xs text-gray-400">Questions about these numbers? Reply to your Backbone account manager, or write to info@backboneindia.com.</p>
    </Frame>
  );
}
