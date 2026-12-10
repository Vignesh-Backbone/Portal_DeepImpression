'use client';

/**
 * Next month's forecast for a brand. Before it is worked out the KAM enters what they expect: a general change in sales
 * and each event coming up (sale, festival, deal) with the DRR spike expected and for how many days.
 */
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { downloadCsv } from '@/lib/csv';
import { forecastMonth, skuNeeds, type ForecastEvent } from '@/lib/forecast';
import type { KamHome } from '@/lib/kamHomeData';
import { btn, card, field, h2, int, money, muted, primary, td, th } from './ui';

type Brand = KamHome['brands'][number];
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

export function ForecastPanel({ b, readOnly = false, onSaved }: { b: Brand; readOnly?: boolean; onSaved?: () => void }) {
  const f0 = b.forecast;
  const [growth, setGrowth] = useState(String(f0.input.growthPct ?? 0));
  const [events, setEvents] = useState<ForecastEvent[]>(f0.input.events ?? []);
  const [note, setNote] = useState(f0.note ?? ''), [busy, setBusy] = useState(false);
  const rate = { units: f0.rateUnits, revenue: f0.rateRevenue };
  // Worked out live as the KAM types, so they see the effect before saving.
  const f = useMemo(() => forecastMonth(rate, f0.month, { growthPct: Number(growth) || 0, events: events.filter((e) => e.from && e.days > 0) }), [growth, events, f0.month, rate.units, rate.revenue]); // eslint-disable-line react-hooks/exhaustive-deps
  const needs = useMemo(() => {
    const inb = new Map(b.stock.lines.map((l) => [`${l.platform}|${l.sku}`, l.inbound]));
    return skuNeeds(b.skus.map((s) => ({ ...s, inbound: inb.get(`${s.platform}|${s.sku}`) ?? 0 })), f);
  }, [b, f]);
  const max = Math.max(1, ...f.byDay.map((d) => d.units));
  const set = (i: number, k: keyof ForecastEvent, v: string) => setEvents((es) => es.map((e, j) => (j === i ? { ...e, [k]: k === 'days' || k === 'spikePct' ? Number(v) : v } : e)));
  const save = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/my-brands/forecast', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brand: b.slug, month: f0.month, growthPct: Number(growth) || 0, events, note }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'Could not save.');
      toast.success('Forecast saved'); onSaved?.();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {([['Today\'s DRR', `${rate.units.toFixed(1)} units · ${money(rate.revenue, b.currency)}`, `average of ${f0.rateDays} day${f0.rateDays === 1 ? '' : 's'} this month`],
          [`${monthName(f0.month)} without events`, `${int(f.baseUnits)} units`, money(f.baseRevenue, b.currency)],
          ['Extra from events', `${int(f.eventUnits)} units`, money(f.eventRevenue, b.currency)],
          [`Forecast for ${monthName(f0.month)}`, `${int(f.units)} units`, money(f.revenue, b.currency)]] as [string, string, string][]).map(([l, v, s]) => (
          <div key={l} className={cn(card, 'p-3')}><div className={muted}>{l}</div><div className="mt-1 text-base font-semibold text-gray-900 dark:text-white">{v}</div><div className={muted}>{s}</div></div>
        ))}
      </div>
      {f0.rateDays < 7 ? <div className="text-xs text-amber-700 dark:text-amber-300">Only {f0.rateDays} day{f0.rateDays === 1 ? '' : 's'} of this month so far: the run rate firms up after the first week.</div> : null}

      <div className={cn(card, 'flex flex-col gap-2')}>
        <div className={h2}>What you expect in {monthName(f0.month)}</div>
        <label className="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-gray-100">General change in daily sales
          <input className={cn(field, 'w-20')} inputMode="decimal" value={growth} disabled={readOnly} onChange={(e) => setGrowth(e.target.value)} aria-label="General change in daily sales, percent" /> %
          <span className={muted}>e.g. 10 for new listings or more ad budget, −15 for a price rise</span>
        </label>
        <div className={muted}>Events: a sale, festival or deal. The spike is how much more than a normal day sells (100% = double) and the days it lasts.</div>
        {events.map((e, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input className={cn(field, 'w-48')} placeholder="Event, e.g. Republic Day sale" value={e.name} disabled={readOnly} onChange={(x) => set(i, 'name', x.target.value)} aria-label="Event name" />
            <input className={field} type="date" value={e.from} disabled={readOnly} onChange={(x) => set(i, 'from', x.target.value)} aria-label="Event starts" />
            <label className="flex items-center gap-1 text-sm text-gray-800 dark:text-gray-100"><input className={cn(field, 'w-16')} inputMode="numeric" value={String(e.days)} disabled={readOnly} onChange={(x) => set(i, 'days', x.target.value)} aria-label="Days it lasts" /> days</label>
            <label className="flex items-center gap-1 text-sm text-gray-800 dark:text-gray-100">DRR spike <input className={cn(field, 'w-20')} inputMode="decimal" value={String(e.spikePct)} disabled={readOnly} onChange={(x) => set(i, 'spikePct', x.target.value)} aria-label="DRR spike percent" /> %</label>
            {!readOnly ? <button className={cn(btn, 'border-transparent')} onClick={() => setEvents((es) => es.filter((_, j) => j !== i))}>Remove</button> : null}
          </div>
        ))}
        {!readOnly ? (
          <div className="flex flex-wrap items-center gap-2">
            <button className={btn} onClick={() => setEvents((es) => [...es, { name: '', from: `${f0.month}-01`, days: 3, spikePct: 100 }])}>Add an event</button>
            <input className={cn(field, 'min-w-56 flex-1')} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
            <button className={primary} disabled={busy || events.some((e) => !e.name.trim() || !e.from || !(e.days > 0))} onClick={save}>Save forecast</button>
          </div>
        ) : f0.note ? <div className="text-sm text-gray-700 dark:text-gray-200">{f0.note}</div> : null}
      </div>

      <div className={card}>
        <div className="flex items-center justify-between"><div className={h2}>Units a day, {monthName(f0.month)}</div><span className={muted}>Amber days carry an event</span></div>
        <div className="mt-2 flex h-28 items-end gap-0.5">
          {f.byDay.map((d) => <div key={d.date} title={`${d.date}: ${d.units.toFixed(0)} units${d.event ? ` · ${d.event}` : ''}`} className={cn('flex-1 rounded-sm', d.event ? 'bg-amber-500' : 'bg-[#7F77C6] dark:bg-[#8F87D8]')} style={{ height: `${Math.max(3, (d.units / max) * 100)}%` }} />)}
        </div>
      </div>

      {needs.length ? (
        <div className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2"><div className={h2}>Stock needed for the forecast</div>
            <button className={btn} onClick={() => downloadCsv(`${b.slug}-forecast-${f0.month}`, ['Brand', 'Platform', 'SKU', 'Product', 'Forecast units', 'In hand + on the way', 'Short by'], needs.map((n) => [b.name, n.platform, n.sku, n.product, n.need, n.have, n.short]))}>Download forecast</button></div>
          <div className={cn(muted, 'mt-1')}>Each product&apos;s share of this month&apos;s units, applied to the forecast.</div>
          <div className="mt-2 max-h-80 overflow-auto"><table className="w-full">
            <thead><tr>{['Product', 'Platform', 'Forecast units', 'In hand + on the way', 'Short by'].map((x) => <th key={x} className={th}>{x}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-100 dark:divide-white/5">{needs.slice(0, 60).map((n) => (
              <tr key={`${n.platform}|${n.sku}`}><td className={cn(td, 'max-w-64 truncate')} title={n.product}>{n.product}</td><td className={td}>{n.platform}</td><td className={td}>{int(n.need)}</td><td className={td}>{int(n.have)}</td><td className={cn(td, n.short ? 'font-medium text-red-700 dark:text-red-300' : '')}>{n.short ? int(n.short) : '—'}</td></tr>
            ))}</tbody>
          </table></div>
        </div>
      ) : null}
    </div>
  );
}
