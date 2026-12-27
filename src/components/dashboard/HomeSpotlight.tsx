'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Plus, Settings2, Trash2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Card } from '@/components/ui/Card';
import { FestiveBanner, useNow } from '@/components/fun/FestiveBanner';
import { Carousel, SpotCard, type Slide } from '@/components/dashboard/SpotCard';
import { festiveState } from '@/lib/fun/festive';
import { SPOT_NOTE_MAX, SPOT_TITLE_MAX, type SpotItem } from '@/lib/spotlight';
import { useAddSpot, useRemoveSpot, useSpotlight, type NewSpot } from '@/hooks/useSpotlight';
import { SaleEventCard } from '@/components/dashboard/SaleEventCard';
import { useSaleEvents } from '@/hooks/useSaleEvents';

const field = 'w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-brand/50 dark:border-white/10 dark:bg-surface-dark dark:text-white';
const BLANK: NewSpot = { title: '', date: '', time: '', kind: 'event', note: '', link: '', clients: false };

/** Admins add and remove what the spotlight shows. Holidays and plan submission come by themselves. */
function Manage({ items, onClose }: { items: SpotItem[]; onClose: () => void }) {
  const add = useAddSpot();
  const remove = useRemoveSpot();
  const [v, setV] = useState<NewSpot>(BLANK);
  const set = (patch: Partial<NewSpot>) => setV((x) => ({ ...x, ...patch }));
  const mine = items.filter((i) => i.managed);
  const today = format(new Date(), 'yyyy-MM-dd');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <Card role="dialog" aria-modal="true" aria-label="Manage the spotlight" onClick={(e) => e.stopPropagation()} className="custom-scrollbar max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-b-none p-5 sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">Top of Home</h2>
            <p className="mt-0.5 text-xs text-zinc-500">Add an event or a deadline and everyone sees it, with a countdown, until it has passed. Holidays and plan submission show by themselves. A platform sale goes on the <a href="/sale-events" className="font-medium text-brand underline underline-offset-2 dark:text-white">Sale events</a> page.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-zinc-400 hover:bg-black/5 dark:hover:bg-white/10"><X className="size-4" /></button>
        </div>

        <form className="mt-4 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); add.mutate(v, { onSuccess: () => setV(BLANK) }); }}>
          <div className="flex gap-1.5" role="radiogroup" aria-label="Kind">
            {(['event', 'deadline'] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={v.kind === k} onClick={() => set({ kind: k })} className={cn('rounded-full border px-3 py-1.5 text-xs font-medium', v.kind === k ? 'border-brand bg-brand text-white' : 'border-black/10 text-zinc-600 dark:border-white/10 dark:text-zinc-300')}>{k === 'event' ? 'Event' : 'Deadline'}</button>
            ))}
          </div>
          <input value={v.title} onChange={(e) => set({ title: e.target.value })} maxLength={SPOT_TITLE_MAX} required placeholder={v.kind === 'event' ? 'Annual day, town hall, team outing…' : 'Appraisal forms close, plans due…'} aria-label="Title" className={field} />
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-zinc-500">Date<input type="date" value={v.date} min={today} onChange={(e) => set({ date: e.target.value })} required className={cn(field, 'mt-1')} /></label>
            <label className="text-xs text-zinc-500">Time (optional, India)<input type="time" value={v.time} onChange={(e) => set({ time: e.target.value })} className={cn(field, 'mt-1')} /></label>
          </div>
          <input value={v.note} onChange={(e) => set({ note: e.target.value })} maxLength={SPOT_NOTE_MAX} placeholder="One line about it (optional)" aria-label="Note" className={field} />
          <input value={v.link} onChange={(e) => set({ link: e.target.value })} maxLength={300} placeholder="Link (optional): /holidays or https://…" aria-label="Link" className={field} />
          <label className="flex items-start gap-2 rounded-lg border border-black/10 p-3 text-xs text-zinc-600 dark:border-white/10 dark:text-zinc-300">
            <input type="checkbox" checked={v.clients} onChange={(e) => set({ clients: e.target.checked })} className="mt-0.5 size-4 accent-[#2B246D]" />
            <span><b className="text-zinc-900 dark:text-white">Also show on client portals.</b> Every client sees the title, date and note on their home. Leave it off for anything internal.</span>
          </label>
          <button type="submit" disabled={add.isPending || v.title.trim().length < 2 || !v.date} className="inline-flex items-center justify-center gap-1.5 self-end rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"><Plus className="size-3.5" /> {add.isPending ? 'Adding…' : v.clients ? 'Add for staff and clients' : 'Add to Home'}</button>
        </form>

        <div className="mt-5 border-t border-black/5 pt-4 dark:border-white/10">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Showing now · {mine.length}</p>
          {mine.length === 0 ? <p className="mt-2 text-sm text-zinc-500">Nothing added yet.</p> : (
            <ul className="mt-2 flex flex-col gap-2">
              {mine.map((i) => (
                <li key={i.id} className="flex items-center gap-3 rounded-xl border border-black/5 p-3 dark:border-white/10">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-900 dark:text-white">{i.title}</p>
                    <p className="text-xs text-zinc-500">{i.kind === 'deadline' ? 'Deadline' : 'Event'} · {format(new Date(i.at), i.allDay ? 'd MMM yyyy' : 'd MMM yyyy, h:mm a')} · {i.clients ? 'staff and clients' : 'staff only'}</p>
                  </div>
                  <button type="button" onClick={() => remove.mutate(i.id)} disabled={remove.isPending} aria-label={`Remove ${i.title}`} className="rounded-lg p-1.5 text-zinc-400 hover:bg-black/5 hover:text-rose-600 dark:hover:bg-white/10"><Trash2 className="size-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}

/**
 * Pinned first on Home. One card at a time, nearest first, with arrows, dots and a swipe when there are several:
 * a sale event while one is on (it takes the year-end card's place), else the year-end card in its season, then
 * events, deadlines, the next holiday and the plan submission countdown.
 * Draws nothing when there is nothing coming (an Admin still gets a thin line to add something).
 * The other staff pages carry the same items as one line (SpotlightStrip); a client's home has GuestSpotlight.
 */
export function HomeSpotlight({ firstName }: { firstName: string }) {
  const now = useNow();
  const { data } = useSpotlight();
  const [managing, setManaging] = useState(false);
  const { data: sales } = useSaleEvents(!!data?.items.some((i) => i.kind === 'sale'));

  if (!now) return null;
  const festive = festiveState(now);
  const items = data?.items ?? [];
  const canManage = !!data?.canManage;
  // A sale event takes the year-end card's place for as long as it is on
  const onSale = items.some((i) => i.kind === 'sale');
  const slides: Slide[] = [
    ...(festive && festive.phase !== 'afterglow' && !onSale ? [{ key: 'year-end', node: <FestiveBanner firstName={firstName} /> }] : []),
    ...items.map((i) => ({ key: i.id, node: i.kind === 'sale' ? <SaleEventCard item={i} view={sales?.events.find((e) => `sale:${e.id}` === i.id)} isLead={!!sales?.isLead} now={now} /> : <SpotCard item={i} now={now} /> })),
  ];

  return (
    <div className="flex flex-col gap-3 empty:hidden">
      <Carousel
        slides={slides}
        tools={canManage ? <button type="button" onClick={() => setManaging(true)} aria-label="Manage what shows here" title="Manage what shows here" className="rounded-full p-1 hover:bg-white/15"><Settings2 className="size-4" /></button> : undefined}
      />

      {slides.length === 0 && canManage && (
        <button type="button" onClick={() => setManaging(true)} className="flex items-center gap-2 rounded-2xl border border-dashed border-black/15 px-4 py-3 text-left text-sm text-zinc-500 transition-colors hover:border-brand/40 hover:text-brand dark:border-white/15 dark:hover:text-white">
          <Plus className="size-4" /> Nothing is coming up. Add an event or a deadline to the top of everyone&apos;s Home.
        </button>
      )}

      {/* From 8 January the year-end card is one line under the slot */}
      {festive?.phase === 'afterglow' && <FestiveBanner firstName={firstName} />}

      {managing && <Manage items={items} onClose={() => setManaging(false)} />}
    </div>
  );
}
