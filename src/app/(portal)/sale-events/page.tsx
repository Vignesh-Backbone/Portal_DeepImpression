'use client';

/**
 * Sale events: a platform's sale with its countdown, and each brand's status for it (deals and deal prices closed,
 * event plan submitted). The leads see every brand and add or remove a sale; a KAM sees and marks their own brands.
 */
import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Plus, Tag, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { BrandMarks } from '@/components/dashboard/SaleEventCard';
import { useNow } from '@/components/fun/FestiveBanner';
import { awayLabel, istStartOf } from '@/lib/spotlight';
import { dueLabel, SALE_NOTE_MAX, SALE_PLATFORMS, SALE_TITLE_MAX, type BrandStatus } from '@/lib/saleEvents';
import type { SaleView } from '@/lib/saleEventsServer';
import { useAddSale, useRemoveSale, useSaleEvents, type NewSale } from '@/hooks/useSaleEvents';

const field = 'w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-brand/50 dark:border-white/10 dark:bg-surface-dark dark:text-white';
const th = 'px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55 whitespace-nowrap';
const td = 'px-4 py-2.5 text-sm text-gray-800 dark:text-gray-100 align-middle';
const BLANK: NewSale = { title: '', platform: 'Amazon', start: '', end: '', planDue: '', dealsDue: '', note: '', clients: true };
const dayText = (d: string) => format(new Date(`${d}T00:00:00`), 'd MMM yyyy');
const stamp = (m: { at: string; by: string } | null) => (m ? `${m.by}, ${format(new Date(m.at), 'd MMM, h:mm a')}` : '');

type Filter = 'all' | 'open' | 'done';
const isDone = (b: BrandStatus) => !!b.skip || (!!b.plan && !!b.deals);

function AddSale({ onDone }: { onDone: () => void }) {
  const add = useAddSale();
  const [v, setV] = useState<NewSale>(BLANK);
  const set = (patch: Partial<NewSale>) => setV((x) => ({ ...x, ...patch }));
  const today = format(new Date(), 'yyyy-MM-dd');
  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">Add a sale event</h2>
      <p className="mt-0.5 text-xs text-zinc-500">It goes to the top of everyone&apos;s Home with a countdown, in place of the year-end card, until the sale ends. Each KAM with a brand on that platform is told in Desk.</p>
      <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); add.mutate(v, { onSuccess: () => { setV(BLANK); onDone(); } }); }}>
        <label className="text-xs text-zinc-500 sm:col-span-2">Sale name<input value={v.title} onChange={(e) => set({ title: e.target.value })} maxLength={SALE_TITLE_MAX} required placeholder="Great Republic Day Sale" className={cn(field, 'mt-1')} /></label>
        <label className="text-xs text-zinc-500">Platform<select value={v.platform} onChange={(e) => set({ platform: e.target.value })} className={cn(field, 'mt-1')}>{SALE_PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select></label>
        <span className="hidden sm:block" />
        <label className="text-xs text-zinc-500">First day of the sale<input type="date" value={v.start} min={today} onChange={(e) => set({ start: e.target.value })} required className={cn(field, 'mt-1')} /></label>
        <label className="text-xs text-zinc-500">Last day (blank = one day)<input type="date" value={v.end} min={v.start || today} onChange={(e) => set({ end: e.target.value })} className={cn(field, 'mt-1')} /></label>
        <label className="text-xs text-zinc-500">Event plans due (blank = first day)<input type="date" value={v.planDue} max={v.end || v.start || undefined} onChange={(e) => set({ planDue: e.target.value })} className={cn(field, 'mt-1')} /></label>
        <label className="text-xs text-zinc-500">Deals and deal prices due (blank = same as plans)<input type="date" value={v.dealsDue} max={v.end || v.start || undefined} onChange={(e) => set({ dealsDue: e.target.value })} className={cn(field, 'mt-1')} /></label>
        <label className="text-xs text-zinc-500 sm:col-span-2">One line about it (optional)<input value={v.note} onChange={(e) => set({ note: e.target.value })} maxLength={SALE_NOTE_MAX} placeholder="Prime early access from the evening before" className={cn(field, 'mt-1')} /></label>
        <label className="flex items-start gap-2 rounded-lg border border-black/10 p-3 text-xs text-zinc-600 dark:border-white/10 dark:text-zinc-300 sm:col-span-2">
          <input type="checkbox" checked={v.clients} onChange={(e) => set({ clients: e.target.checked })} className="mt-0.5 size-4 accent-[#2B246D]" />
          <span><b className="text-zinc-900 dark:text-white">Also remind each brand on its client portal.</b> A brand on this platform sees the sale, the countdown and a line asking it to close its deals and deal prices with its Backbone manager. It never sees other brands or any status.</span>
        </label>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" onClick={onDone} className="rounded-full border border-black/10 px-4 py-2 text-xs font-semibold text-zinc-600 dark:border-white/10 dark:text-zinc-300">Cancel</button>
          <button type="submit" disabled={add.isPending || v.title.trim().length < 2 || !v.start} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"><Plus className="size-3.5" /> {add.isPending ? 'Adding…' : 'Add sale event'}</button>
        </div>
      </form>
    </Card>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'warn' }) {
  return (
    <div className="rounded-xl border border-black/10 bg-white px-4 py-3 dark:border-white/10 dark:bg-white/5">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className={cn('mt-0.5 text-xl font-semibold tabular-nums text-zinc-950 dark:text-white', tone === 'good' && 'text-emerald-600 dark:text-emerald-400', tone === 'warn' && 'text-amber-600 dark:text-amber-400')}>{value}</p>
    </div>
  );
}

function SaleBoard({ sale, isLead, canManage, now }: { sale: SaleView; isLead: boolean; canManage: boolean; now: Date }) {
  const remove = useRemoveSale();
  const [filter, setFilter] = useState<Filter>('all');
  const [kam, setKam] = useState('');
  const [confirming, setConfirming] = useState(false);
  const c = sale.counts;
  const kams = useMemo(() => [...new Set(sale.brands.map((b) => b.kam))].filter(Boolean).sort(), [sale.brands]);
  const rows = sale.brands.filter((b) => (filter === 'all' || (filter === 'done') === isDone(b)) && (!kam || b.kam === kam));
  const live = sale.phase === 'live';

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 bg-[linear-gradient(135deg,#1A0B2E_0%,#7C2D12_45%,#EA580C_100%)] p-5 text-white">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-white/70"><Tag className="size-3.5" /> {sale.platform} · {live ? `Live, ends ${awayLabel(istStartOf(sale.end).toISOString(), now).toLowerCase()}` : `Starts ${awayLabel(istStartOf(sale.start).toISOString(), now).toLowerCase()}`}</p>
          <h2 className="mt-1 break-words text-xl font-semibold tracking-tight">{sale.title}</h2>
          <p className="mt-1 text-sm text-white/80">{dayText(sale.start)}{sale.end !== sale.start ? ` to ${dayText(sale.end)}` : ''}{sale.clients ? ' · brands are reminded on their portal' : ' · staff only'}</p>
          {sale.note && <p className="mt-1 max-w-2xl text-sm text-white/70">{sale.note}</p>}
        </div>
        {canManage && <button type="button" onClick={() => setConfirming(true)} disabled={remove.isPending} className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-50"><Trash2 className="size-3.5" /> Remove</button>}
      </div>

      {sale.brands.length === 0 ? (
        <p className="p-5 text-sm text-zinc-500">{isLead ? `No active brand with a KAM is on ${sale.platform}.` : 'None of your brands is on this platform, so there is nothing for you to submit.'}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 p-5 lg:grid-cols-4">
            <Stat label={isLead ? 'Brands taking part' : 'Your brands taking part'} value={`${c.total}`} />
            <Stat label={`Event plans submitted · ${dueLabel(sale.planDue, now)}`} value={`${c.plan} of ${c.total}`} tone={c.planOpen === 0 ? 'good' : 'warn'} />
            <Stat label={`Deals and prices closed · ${dueLabel(sale.dealsDue, now)}`} value={`${c.deals} of ${c.total}`} tone={c.dealsOpen === 0 ? 'good' : 'warn'} />
            <Stat label="Not taking part" value={`${c.skip}`} />
          </div>

          <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
            {(['all', 'open', 'done'] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f} className={cn('rounded-full border px-3 py-1 text-xs font-medium', filter === f ? 'border-brand bg-brand text-white' : 'border-black/10 text-zinc-600 dark:border-white/10 dark:text-zinc-300')}>{f === 'all' ? 'All brands' : f === 'open' ? 'Still open' : 'Done'}</button>
            ))}
            {isLead && kams.length > 1 && (
              <select value={kam} onChange={(e) => setKam(e.target.value)} aria-label="KAM" className="rounded-full border border-black/10 bg-white px-3 py-1 text-xs text-zinc-700 dark:border-white/10 dark:bg-surface-dark dark:text-zinc-200">
                <option value="">Every KAM</option>
                {kams.map((k) => <option key={k}>{k}</option>)}
              </select>
            )}
          </div>

          <div className="custom-scrollbar overflow-x-auto border-t border-black/5 dark:border-white/10">
            <table className="w-full min-w-[640px]">
              <thead><tr><th className={th}>Brand</th>{isLead && <th className={th}>KAM</th>}<th className={th}>Deals and event plan</th><th className={th}>Last update</th></tr></thead>
              <tbody className="divide-y divide-black/5 dark:divide-white/10">
                {rows.map((b) => {
                  const last = [b.skip, b.plan, b.deals].filter((m): m is NonNullable<typeof m> => !!m).sort((x, y) => y.at.localeCompare(x.at))[0] ?? null;
                  return (
                    <tr key={b.clientId}>
                      <td className={cn(td, 'font-medium')}>{b.name}</td>
                      {isLead && <td className={td}>{b.kam}</td>}
                      <td className={td}><BrandMarks eventId={sale.id} brand={b} withLink /></td>
                      <td className={cn(td, 'whitespace-nowrap text-xs text-zinc-500')}>{stamp(last) || 'Nothing yet'}</td>
                    </tr>
                  );
                })}
                {rows.length === 0 && <tr><td className={cn(td, 'text-zinc-500')} colSpan={isLead ? 4 : 3}>No brand matches this filter.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirming} destructive title={`Remove ${sale.title}?`} confirmLabel="Remove"
        description="It comes off everyone's Home and off the client portals, and every brand's status for it is deleted. This cannot be undone."
        onConfirm={() => { setConfirming(false); remove.mutate(sale.id); }} onCancel={() => setConfirming(false)}
      />
    </Card>
  );
}

export default function SaleEventsPage() {
  const now = useNow(60_000);
  const { data, isLoading, isError } = useSaleEvents();
  const [adding, setAdding] = useState(false);
  const events = data?.events ?? [];

  return (
    <div>
      <PageHeader
        title="Sale events"
        description={data?.isLead ? 'Each platform sale, and every brand\'s deals and event plan for it.' : 'Each platform sale, and your brands\' deals and event plan for it.'}
        actions={data?.canManage && !adding ? <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white"><Plus className="size-4" /> Add sale event</button> : undefined}
      />
      <div className="flex flex-col gap-5">
        {adding && <AddSale onDone={() => setAdding(false)} />}
        {isError && <Card className="p-5 text-sm text-rose-600">The sale events could not be loaded. Please refresh the page.</Card>}
        {isLoading && <Card className="p-5 text-sm text-zinc-500">Loading…</Card>}
        {!isLoading && !isError && events.length === 0 && !adding && (
          <Card className="p-8 text-center text-sm text-zinc-500">No sale is announced right now.{data?.canManage ? ' When a platform announces one, add it here and it takes the top of everyone\'s Home.' : ''}</Card>
        )}
        {now && events.map((e) => <SaleBoard key={e.id} sale={e} isLead={!!data?.isLead} canManage={!!data?.canManage} now={now} />)}
      </div>
    </div>
  );
}
