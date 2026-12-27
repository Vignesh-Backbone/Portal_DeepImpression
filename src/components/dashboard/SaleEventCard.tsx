'use client';

import { useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { ArrowRight, Check, CircleDashed, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SpotCard } from '@/components/dashboard/SpotCard';
import { dueLabel, SALE_HOME_ROWS, type BrandStatus, type MarkKind } from '@/lib/saleEvents';
import type { SaleView } from '@/lib/saleEventsServer';
import type { SpotItem } from '@/lib/spotlight';
import { useMarkBrand } from '@/hooks/useSaleEvents';

const dayText = (d: string) => format(new Date(`${d}T00:00:00`), 'd MMM');

/** One mark on a brand: a filled pill when done (press to take it back), an outlined one when still open. */
function MarkPill({ done, label, doneLabel, busy, onClick, dark }: { done: boolean; label: string; doneLabel: string; busy: boolean; onClick: () => void; dark?: boolean }) {
  return (
    <button
      type="button" onClick={onClick} disabled={busy} aria-pressed={done} title={done ? 'Press to take this back' : undefined}
      className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-50',
        done
          ? dark ? 'border-emerald-300/60 bg-emerald-500 text-white' : 'border-emerald-500/30 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
          : dark ? 'border-white/30 text-white hover:bg-white/15' : 'border-black/15 text-zinc-700 hover:bg-black/5 dark:border-white/20 dark:text-zinc-200 dark:hover:bg-white/10')}
    >
      {done ? <Check className="size-3.5" /> : <CircleDashed className="size-3.5" />} {done ? doneLabel : label}
    </button>
  );
}

/**
 * A brand's two marks for a sale (deals closed, event plan submitted) with "not taking part". Submitting the plan
 * asks for an optional link to it first, and "not taking part" is offered, on the board (`withLink`); the Home card
 * (`dark`) keeps to the two marks.
 */
export function BrandMarks({ eventId, brand, dark, withLink }: { eventId: string; brand: BrandStatus; dark?: boolean; withLink?: boolean }) {
  const mark = useMarkBrand(eventId);
  const [asking, setAsking] = useState(false);
  const [link, setLink] = useState('');
  const send = (kind: MarkKind, on: boolean, l?: string) => mark.mutate({ clientId: brand.clientId, kind, on, link: l }, { onSuccess: () => { setAsking(false); setLink(''); } });

  if (brand.skip) {
    return (
      <span className="flex flex-wrap items-center gap-2">
        <span className={cn('rounded-full px-2.5 py-1 text-xs font-medium', dark ? 'bg-white/10 text-white/70' : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300')}>Not taking part</span>
        {brand.canMark && <button type="button" onClick={() => send('skip', false)} disabled={mark.isPending} className={cn('text-xs underline underline-offset-2 disabled:opacity-50', dark ? 'text-white/70' : 'text-zinc-500')}>Undo</button>}
      </span>
    );
  }
  if (asking) {
    return (
      <form className="flex w-full flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); send('plan', true, link); }}>
        <input value={link} onChange={(e) => setLink(e.target.value)} maxLength={300} autoFocus placeholder="Link to the plan (optional, https://…)" aria-label={`Link to the ${brand.name} event plan`} className="min-w-0 flex-1 rounded-lg border border-black/10 bg-white px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-brand/50" />
        <button type="submit" disabled={mark.isPending} className="rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{mark.isPending ? 'Saving…' : 'Mark submitted'}</button>
        <button type="button" onClick={() => setAsking(false)} className={cn('text-xs underline underline-offset-2', dark ? 'text-white/70' : 'text-zinc-500')}>Cancel</button>
      </form>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <MarkPill dark={dark} done={!!brand.deals} label="Deals to close" doneLabel="Deals closed" busy={mark.isPending || !brand.canMark} onClick={() => send('deals', !brand.deals)} />
      <MarkPill dark={dark} done={!!brand.plan} label="Submit plan" doneLabel="Plan submitted" busy={mark.isPending || !brand.canMark} onClick={() => (brand.plan ? send('plan', false) : withLink ? setAsking(true) : send('plan', true))} />
      {brand.plan?.link && <a href={brand.plan.link} target="_blank" rel="noopener noreferrer" aria-label={`Open the ${brand.name} event plan`} className={cn('rounded-full p-1', dark ? 'text-white/70 hover:bg-white/15' : 'text-zinc-500 hover:bg-black/5')}><ExternalLink className="size-3.5" /></a>}
      {withLink && brand.canMark && !brand.plan && !brand.deals && <button type="button" onClick={() => send('skip', true)} disabled={mark.isPending} className={cn('text-xs underline underline-offset-2 disabled:opacity-50', dark ? 'text-white/60' : 'text-zinc-500')}>Not taking part</button>}
    </span>
  );
}

function Meter({ label, done, total }: { label: string; done: number; total: number }) {
  return (
    <div className="min-w-40 flex-1">
      <p className="flex items-baseline justify-between gap-2 text-xs text-white/75"><span>{label}</span><span className="font-semibold tabular-nums text-white">{done} of {total}</span></p>
      <div className="mt-1 h-1.5 rounded-full bg-white/15" role="img" aria-label={`${label}: ${done} of ${total}`}><div className="h-1.5 rounded-full bg-emerald-400" style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} /></div>
    </div>
  );
}

/**
 * The sale event on Home: the countdown, then what this person owes. A KAM gets their brands with the two marks;
 * a lead gets the team's progress and the way to the board; anyone else the countdown alone.
 */
export function SaleEventCard({ item, view, isLead, now }: { item: SpotItem; view: SaleView | undefined; isLead: boolean; now: Date }) {
  if (!view || view.brands.length === 0) return <SpotCard item={item} now={now} />;
  const c = view.counts;
  // The rows below carry their own way to the board, so the card's "Open" button is dropped
  const head = { ...item, link: undefined };
  const when = `${view.platform} · ${view.start === view.end ? format(new Date(`${view.start}T00:00:00`), 'EEEE, d MMMM yyyy') : `${dayText(view.start)} to ${format(new Date(`${view.end}T00:00:00`), 'd MMM yyyy')}`}`;
  const dues = <p className="text-xs text-white/70">Event plans {dueLabel(view.planDue, now)} ({dayText(view.planDue)}) · deals and deal prices {dueLabel(view.dealsDue, now)} ({dayText(view.dealsDue)})</p>;

  if (isLead) {
    return (
      <SpotCard item={head} now={now} when={when}>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-x-6 gap-y-3"><Meter label="Event plans submitted" done={c.plan} total={c.total} /><Meter label="Deals and prices closed" done={c.deals} total={c.total} /></div>
          <div className="flex flex-wrap items-center justify-between gap-2">{dues}<Link href="/sale-events" className="inline-flex items-center gap-1 text-xs font-semibold text-white underline underline-offset-4">Every brand&apos;s status <ArrowRight className="size-3.5" /></Link></div>
        </div>
      </SpotCard>
    );
  }

  // Still-open brands first, so what needs doing is on top
  const rows = [...view.brands].sort((a, b) => Number(!!(a.plan && a.deals) || !!a.skip) - Number(!!(b.plan && b.deals) || !!b.skip) || a.name.localeCompare(b.name));
  const more = rows.length - SALE_HOME_ROWS;
  return (
    <SpotCard item={head} now={now} when={when}>
      <div className="flex flex-col gap-3">
        {dues}
        <ul className="flex flex-col divide-y divide-white/10">
          {rows.slice(0, SALE_HOME_ROWS).map((b) => (
            <li key={b.clientId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2 first:pt-0 last:pb-0">
              <span className="min-w-0 flex-1 basis-40 truncate text-sm font-medium">{b.name}</span>
              <BrandMarks eventId={view.id} brand={b} dark />
            </li>
          ))}
        </ul>
        <Link href="/sale-events" className="inline-flex items-center gap-1 self-start text-xs font-semibold text-white underline underline-offset-4">{more > 0 ? `And ${more} more ${more === 1 ? 'brand' : 'brands'}` : 'Add the plan link'} <ArrowRight className="size-3.5" /></Link>
      </div>
    </SpotCard>
  );
}
