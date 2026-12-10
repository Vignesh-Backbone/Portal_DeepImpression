'use client';

import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { CHANNELS, type Pool } from '@/lib/wms/pool';
import {
  DELIVERY, DELIVERY_LABEL, NO_ENTITY, PRODUCT_RANGES, deliverySummary, dispatchPeriods, dispatchTrend, productsSold,
  type Delivery, type Period, type ProductRange, type ProductSold,
} from '@/lib/wms/dispatchStats';
import { cn } from '@/lib/utils';

const card = 'rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3';
const strong = 'text-gray-900 dark:text-white';
const body = 'text-gray-700 dark:text-violet-200';
const muted = 'text-gray-500 dark:text-violet-300/55';
const th = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const td = 'px-3 py-2 text-sm text-gray-700 dark:text-violet-200';
const row = 'border-b border-gray-100 last:border-0 dark:border-violet-900/20';
const chip = (on: boolean) => cn('rounded-lg px-2.5 py-1 text-xs font-medium', on ? 'bg-brand text-white' : 'border border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-white/10 dark:text-violet-200 dark:hover:bg-white/5');
const n = (v: number) => v.toLocaleString('en-IN');
const day = (d: string, withYear = false) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' }) : d || '–');

/** One colour per channel, the same in the bars, the legend and the tables. */
const CHANNEL_DOT: Record<string, string> = { Website: 'bg-brand', CRED: 'bg-sky-500 dark:bg-sky-400', 'Easy Ship': 'bg-amber-500 dark:bg-amber-400' };
const dot = (c: string) => CHANNEL_DOT[c] ?? 'bg-gray-400 dark:bg-gray-500';
const DELIVERY_TONE: Record<Delivery, string> = {
  DELIVERED: 'text-emerald-700 dark:text-emerald-300', OUT_FOR_DELIVERY: 'text-teal-700 dark:text-teal-300', IN_TRANSIT: 'text-sky-700 dark:text-sky-300',
  PICKUP_PENDING: 'text-amber-700 dark:text-amber-300', EXCEPTION: 'text-red-700 dark:text-red-300', RTO: 'text-orange-700 dark:text-orange-300',
  CANCELLED: 'text-gray-600 dark:text-gray-300', UNKNOWN: 'text-gray-600 dark:text-gray-300',
};
const DELIVERY_PILL: Record<Delivery, string> = {
  DELIVERED: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200', OUT_FOR_DELIVERY: 'bg-teal-100 text-teal-900 dark:bg-teal-500/15 dark:text-teal-200',
  IN_TRANSIT: 'bg-sky-100 text-sky-900 dark:bg-sky-500/15 dark:text-sky-200', PICKUP_PENDING: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200',
  EXCEPTION: 'bg-red-100 text-red-900 dark:bg-red-500/15 dark:text-red-200', RTO: 'bg-orange-100 text-orange-900 dark:bg-orange-500/15 dark:text-orange-200',
  CANCELLED: 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200', UNKNOWN: 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200',
};

export function Section({ title, hint, right, children }: { title: string; hint?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><h2 className={cn('text-base font-semibold', strong)}>{title}</h2>{hint && <p className={cn('text-xs', muted)}>{hint}</p>}</div>
        {right}
      </div>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className={cn(card, 'p-6 text-center text-sm', muted)}>{children}</p>;

/**
 * The Daily dispatch dashboard: what has gone out (today, this week, this month, ever) per channel and billing
 * company, the products sold, the last 30 days, and where the pulled Website orders are with the courier.
 */
export function DispatchDashboard({ pool, today, connected }: { pool: Pool; today: string; connected: boolean }) {
  const periods = useMemo(() => dispatchPeriods(pool.dispatches, today), [pool.dispatches, today]);
  const seen = useMemo(() => new Set(pool.dispatches.filter((d) => !d.reversed).map((d) => d.channel)), [pool.dispatches]);
  const channels = useMemo(() => [...Object.keys(CHANNELS), ...[...seen].filter((c) => !(c in CHANNELS))], [seen]);
  const entities = useMemo(() => {
    const used = new Set(periods.flatMap((p) => Object.keys(p.byEntity)));
    return [...pool.entities, ...[...used].filter((e) => !pool.entities.includes(e))].filter((e) => used.has(e) || e !== NO_ENTITY);
  }, [periods, pool.entities]);
  const anything = periods[3].units > 0;

  return (
    <div className="space-y-6">
      <Section title="Dispatched" hint="Units that left the warehouse as daily dispatches (Easy Ship, Website, CRED). Orders are as entered or confirmed; entries taken back are not counted.">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {periods.map((p) => <PeriodTile key={p.key} p={p} channels={channels} />)}
        </div>
        {anything && (
          <div className="grid gap-3 lg:grid-cols-2">
            <Breakdown title="By channel" rows={channels} periods={periods} pick={(p, k) => p.byChannel[k]} marker={(c) => <span className={cn('mr-2 inline-block h-2.5 w-2.5 rounded-sm', dot(c))} />} sub={(c) => CHANNELS[c] ? `off ${CHANNELS[c]}` : ''} />
            <Breakdown title="By billing company" rows={entities} periods={periods} pick={(p, k) => p.byEntity[k]} sub={(e) => (e === NO_ENTITY ? 'no billing company chosen' : '')} />
          </div>
        )}
      </Section>

      <Trend pool={pool} today={today} channels={channels} />
      <Products pool={pool} today={today} channels={channels} />
      <DeliveryStatus pool={pool} today={today} connected={connected} />
    </div>
  );
}

function PeriodTile({ p, channels }: { p: Period; channels: string[] }) {
  return (
    <div className={cn(card, 'p-4')}>
      <p className={cn('text-xs uppercase tracking-wide', muted)}>{p.label}</p>
      <p className={cn('mt-1 text-2xl font-semibold', strong)}>{n(p.units)} <span className={cn('text-sm font-normal', muted)}>units</span></p>
      <p className={cn('text-xs', body)}>{n(p.orders)} order{p.orders === 1 ? '' : 's'} · {p.key === 'today' ? day(p.from) : `since ${day(p.from, p.key === 'all')}`}</p>
      <ul className="mt-2 space-y-0.5">
        {channels.filter((c) => p.byChannel[c]).map((c) => (
          <li key={c} className={cn('flex items-center justify-between text-xs', body)}><span className="flex items-center gap-1.5"><span className={cn('inline-block h-2 w-2 rounded-sm', dot(c))} />{c}</span><span className={cn('font-medium', strong)}>{n(p.byChannel[c].units)}</span></li>
        ))}
        {p.units === 0 && <li className={cn('text-xs', muted)}>Nothing dispatched.</li>}
      </ul>
    </div>
  );
}

function Breakdown({ title, rows, periods, pick, marker, sub }: { title: string; rows: string[]; periods: Period[]; pick: (p: Period, k: string) => { units: number; orders: number } | undefined; marker?: (k: string) => ReactNode; sub?: (k: string) => string }) {
  return (
    <div className={cn(card, 'overflow-x-auto')}>
      <p className={cn('px-3 pt-3 text-sm font-semibold', strong)}>{title}</p>
      <table className="w-full min-w-[460px]">
        <thead><tr className="border-b border-gray-200 dark:border-violet-900/40"><th className={th} />{periods.map((p) => <th key={p.key} className={cn(th, 'text-right')}>{p.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((k) => (
            <tr key={k} className={row}>
              <td className={td}><span className={cn('flex items-center font-medium', strong)}>{marker?.(k)}{k}</span>{sub?.(k) && <span className={cn('block text-xs', muted)}>{sub(k)}</span>}</td>
              {periods.map((p) => { const x = pick(p, k); return <td key={p.key} className={cn(td, 'text-right')}>{x ? <><span className={cn('font-medium', strong)}>{n(x.units)}</span><span className={cn('block text-xs', muted)}>{n(x.orders)} ord.</span></> : <span className={muted}>–</span>}</td>; })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Trend({ pool, today, channels }: { pool: Pool; today: string; channels: string[] }) {
  const days = useMemo(() => dispatchTrend(pool.dispatches, today, 30), [pool.dispatches, today]);
  const total = days.reduce((t, d) => t + d.units, 0), max = Math.max(1, ...days.map((d) => d.units));
  const best = days.reduce((b, d) => (d.units > b.units ? d : b), days[0]);
  const active = days.filter((d) => d.units > 0).length;
  return (
    <Section title="Last 30 days" hint="Units dispatched each day, coloured by channel. Hover a bar for the day's numbers.">
      {total === 0 ? <Empty>Nothing was dispatched in the last 30 days.</Empty> : (
        <div className={cn(card, 'p-4')}>
          <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-xs">
            <span className={body}><b className={strong}>{n(total)}</b> units in 30 days</span>
            <span className={body}><b className={strong}>{n(Math.round(total / 30))}</b> a day on average</span>
            <span className={body}>Busiest: <b className={strong}>{day(best.date)}</b> ({n(best.units)})</span>
            <span className={body}><b className={strong}>{active}</b> days with dispatches</span>
            <span className="ml-auto flex flex-wrap gap-3">{channels.map((c) => <span key={c} className={cn('flex items-center gap-1.5', body)}><span className={cn('inline-block h-2.5 w-2.5 rounded-sm', dot(c))} />{c}</span>)}</span>
          </div>
          <div className="flex h-40 items-end gap-[3px] border-b border-gray-200 dark:border-violet-900/40" role="img" aria-label={`Units dispatched per day over the last 30 days, ${n(total)} in all`}>
            {days.map((d) => (
              <div key={d.date} className="group flex h-full flex-1 flex-col justify-end" title={`${day(d.date)}: ${n(d.units)} units${d.units ? ` (${channels.filter((c) => d.byChannel[c]).map((c) => `${c} ${n(d.byChannel[c])}`).join(', ')})` : ''}`}>
                <div className="flex flex-col-reverse overflow-hidden rounded-t-sm group-hover:opacity-80" style={{ height: `${(d.units / max) * 100}%` }}>
                  {channels.filter((c) => d.byChannel[c]).map((c) => <div key={c} className={dot(c)} style={{ height: `${(d.byChannel[c] / d.units) * 100}%` }} />)}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-[3px]">
            {days.map((d, i) => <span key={d.date} className={cn('flex-1 text-center text-[10px] leading-tight', d.date === today ? 'font-semibold text-gray-900 dark:text-white' : muted)}>{i % 5 === 4 || d.date === today ? day(d.date) : ''}</span>)}
          </div>
          <p className={cn('mt-1 text-right text-[11px]', muted)}>Tallest bar = {n(max)} units</p>
        </div>
      )}
    </Section>
  );
}

type SortKey = 'units' | 'name' | 'last' | `ch:${string}`;
function Products({ pool, today, channels }: { pool: Pool; today: string; channels: string[] }) {
  const [range, setRange] = useState<ProductRange>('month');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'units', desc: true });
  const list = useMemo(() => productsSold(pool.dispatches, range, today), [pool.dispatches, range, today]);
  const cols = channels.filter((c) => list.some((p) => p.byChannel[c]));
  const sorted = useMemo(() => {
    const val = (p: ProductSold): string | number => (sort.key === 'units' ? p.units : sort.key === 'name' ? (p.name || p.code).toLowerCase() : sort.key === 'last' ? p.last : p.byChannel[sort.key.slice(3)] ?? 0);
    return [...list].sort((a, b) => { const x = val(a), y = val(b); const c = x < y ? -1 : x > y ? 1 : 0; return (sort.desc ? -c : c) || b.units - a.units; });
  }, [list, sort]);
  const total = list.reduce((t, p) => t + p.units, 0);
  const head = (key: SortKey, text: string, right = true) => (
    <th className={cn(th, right && 'text-right')} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      <button className={cn('inline-flex items-center gap-1 uppercase hover:text-gray-900 dark:hover:text-white', sort.key === key && 'text-gray-900 dark:text-white')} onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== 'name' }))}>
        {text}{sort.key === key && (sort.desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
      </button>
    </th>
  );
  return (
    <Section title="Products sold" hint="Units per product from the daily dispatches, by channel. Click a column to sort."
      right={<div className="flex gap-1" role="group" aria-label="Period">{(Object.keys(PRODUCT_RANGES) as ProductRange[]).map((r) => <button key={r} className={chip(range === r)} aria-pressed={range === r} onClick={() => setRange(r)}>{PRODUCT_RANGES[r]}</button>)}</div>}>
      {list.length === 0 ? <Empty>No products dispatched {range === 'all' ? 'yet' : range === 'month' ? 'this month' : 'in the last 30 days'}.</Empty> : (
        <div className={cn(card, 'overflow-x-auto')}>
          <table className="w-full min-w-[640px]">
            <thead><tr className="border-b border-gray-200 dark:border-violet-900/40"><th className={cn(th, 'w-10')}>#</th>{head('name', 'Product', false)}{cols.map((c) => <Fragment key={c}>{head(`ch:${c}`, c)}</Fragment>)}{head('units', 'Total units')}<th className={cn(th, 'text-right')}>Share</th>{head('last', 'Last dispatched')}</tr></thead>
            <tbody>
              {sorted.map((p, i) => (
                <tr key={p.code} className={row}>
                  <td className={cn(td, muted)}>{i + 1}</td>
                  <td className={td}><p className={cn('font-medium', strong)}>{p.name || p.code}</p><p className={cn('text-xs', muted)}>{p.code}</p></td>
                  {cols.map((c) => <td key={c} className={cn(td, 'text-right')}>{p.byChannel[c] ? n(p.byChannel[c]) : <span className={muted}>–</span>}</td>)}
                  <td className={cn(td, 'text-right font-semibold', strong)}>{n(p.units)}</td>
                  <td className={cn(td, 'text-right')}>
                    <span className="inline-flex items-center gap-2"><span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-gray-100 sm:inline-block dark:bg-white/10"><span className="block h-full bg-brand" style={{ width: `${(p.units / total) * 100}%` }} /></span>{Math.round((p.units / total) * 100)}%</span>
                  </td>
                  <td className={cn(td, 'whitespace-nowrap text-right')}>{day(p.last, true)}</td>
                </tr>
              ))}
              <tr className="bg-gray-50 dark:bg-white/[0.03]">
                <td className={td} /><td className={cn(td, 'text-xs uppercase tracking-wide', muted)}>{list.length} product{list.length === 1 ? '' : 's'}</td>
                {cols.map((c) => <td key={c} className={cn(td, 'text-right font-semibold', strong)}>{n(list.reduce((t, p) => t + (p.byChannel[c] ?? 0), 0))}</td>)}
                <td className={cn(td, 'text-right font-semibold', strong)}>{n(total)}</td><td className={td} /><td className={td} />
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

const LATE_OPTIONS = [3, 5, 7, 10];
function DeliveryStatus({ pool, today, connected }: { pool: Pool; today: string; connected: boolean }) {
  const [after, setAfter] = useState(5);
  const s = useMemo(() => deliverySummary(pool.orders, today, after), [pool.orders, today, after]);
  const shown = DELIVERY.filter((k) => k !== 'UNKNOWN' || s.counts.UNKNOWN > 0);
  return (
    <Section title="Delivery status" hint="Website orders pulled from Shiprocket, with the courier's latest status (refreshed at every pull). Easy Ship parcels are tracked by Amazon and typed entries have no tracking, so they are not here.">
      {s.total === 0 ? <Empty>{connected ? 'No Website orders have been pulled from Shiprocket yet.' : 'Shiprocket is not connected yet, so there is no courier status to show.'}</Empty> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
            {shown.map((k) => (
              <div key={k} className={cn(card, 'p-3')}>
                <p className={cn('text-xs', muted)}>{DELIVERY_LABEL[k]}</p>
                <p className={cn('mt-0.5 text-xl font-semibold', s.counts[k] ? DELIVERY_TONE[k] : muted)}>{n(s.counts[k])}</p>
                <p className={cn('text-[11px]', muted)}>{s.total ? Math.round((s.counts[k] / s.total) * 100) : 0}% of {n(s.total)}</p>
              </div>
            ))}
          </div>
          <div className={cn(card, 'overflow-x-auto')}>
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-3">
              <p className={cn('text-sm font-semibold', strong)}>Not delivered yet, {after}+ days after leaving <span className={cn('font-normal', muted)}>({n(s.late.length)})</span></p>
              <div className="flex items-center gap-1" role="group" aria-label="Days since dispatch"><span className={cn('mr-1 text-xs', muted)}>Older than</span>{LATE_OPTIONS.map((d) => <button key={d} className={chip(after === d)} aria-pressed={after === d} onClick={() => setAfter(d)}>{d} days</button>)}</div>
            </div>
            {s.late.length === 0 ? <p className={cn('px-3 pb-4 pt-2 text-sm', muted)}>None: every order that left {after} or more days ago is delivered, returned or cancelled.</p> : (
              <table className="mt-2 w-full min-w-[760px]">
                <thead><tr className="border-b border-gray-200 dark:border-violet-900/40"><th className={th}>Order</th><th className={th}>Left on</th><th className={cn(th, 'text-right')}>Days</th><th className={th}>Courier status</th><th className={th}>AWB</th><th className={th}>Products</th><th className={cn(th, 'text-right')}>Units</th></tr></thead>
                <tbody>
                  {s.late.slice(0, 100).map((o) => (
                    <tr key={o.key} className={row}>
                      <td className={td}><span className={cn('font-medium', strong)}>{o.orderNo}</span><span className={cn('block text-xs', muted)}>{o.channel}{o.confirmed ? '' : ' · not confirmed yet'}</span></td>
                      <td className={cn(td, 'whitespace-nowrap')}>{day(o.shippedOn)}</td>
                      <td className={cn(td, 'text-right font-semibold', o.age >= after * 2 ? 'text-red-600 dark:text-red-400' : strong)}>{o.age}</td>
                      <td className={td}><span className={cn('inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', DELIVERY_PILL[o.delivery])}>{o.status || DELIVERY_LABEL[o.delivery]}</span></td>
                      <td className={cn(td, 'font-mono text-xs')}>{o.awb || '–'}</td>
                      <td className={cn(td, 'max-w-xs truncate text-xs')} title={o.products}>{o.products}</td>
                      <td className={cn(td, 'text-right')}>{n(o.units)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {s.late.length > 100 && <p className={cn('px-3 pb-3 text-xs', muted)}>Showing the 100 oldest of {n(s.late.length)}.</p>}
          </div>
        </>
      )}
    </Section>
  );
}
