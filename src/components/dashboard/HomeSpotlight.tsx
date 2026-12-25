'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { format } from 'date-fns';
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Hourglass, PartyPopper, Plus, Settings2, Trash2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Card } from '@/components/ui/Card';
import { FestiveBanner, Tile, useNow } from '@/components/fun/FestiveBanner';
import { countdownParts, festiveState } from '@/lib/fun/festive';
import { awayLabel, daysAway, SPOT_NOTE_MAX, SPOT_TITLE_MAX, type SpotItem, type SpotKind } from '@/lib/spotlight';
import { useAddSpot, useRemoveSpot, useSpotlight, type NewSpot } from '@/hooks/useSpotlight';

const LOOK: Record<SpotKind, { label: string; icon: React.ElementType; bg: string; glow: string }> = {
  event:    { label: 'Coming up',       icon: CalendarDays,  bg: 'bg-[linear-gradient(135deg,#0B1026_0%,#1E1B4B_45%,#3730A3_100%)]', glow: 'bg-sky-400/25' },
  deadline: { label: 'Deadline',        icon: Hourglass,     bg: 'bg-[linear-gradient(135deg,#1F0A1A_0%,#4A1235_45%,#9F1239_100%)]', glow: 'bg-amber-400/25' },
  holiday:  { label: 'Holiday',         icon: PartyPopper,   bg: 'bg-[linear-gradient(135deg,#052E2B_0%,#065F46_45%,#0F766E_100%)]', glow: 'bg-lime-300/25' },
  plan:     { label: 'Plan submission', icon: ClipboardList, bg: 'bg-[linear-gradient(135deg,#1C1206_0%,#78350F_45%,#B45309_100%)]', glow: 'bg-yellow-300/25' },
};

/** One event, deadline, holiday or plan countdown, drawn in the same family as the year-end card. */
function SpotCard({ item, now }: { item: SpotItem; now: Date }) {
  const look = LOOK[item.kind];
  const Icon = look.icon;
  const at = new Date(item.at);
  const left = countdownParts(at.getTime() - now.getTime());
  const today = item.allDay && daysAway(item.at, now) <= 0;
  const when = `${format(at, 'EEEE, d MMMM yyyy')}${item.allDay ? '' : ` · ${format(at, 'h:mm a')}`}`;
  const internal = item.link?.startsWith('/');

  return (
    <section className={cn('relative overflow-hidden rounded-2xl text-white shadow-lg shadow-indigo-950/20', look.bg)}>
      <div aria-hidden className={cn('pointer-events-none absolute -left-10 -top-24 size-72 animate-blob rounded-full blur-3xl', look.glow)} />
      <div aria-hidden className="pointer-events-none absolute -bottom-28 right-1/4 size-72 animate-blob rounded-full bg-white/10 blur-3xl [animation-delay:-6s]" />
      <Icon aria-hidden className="pointer-events-none absolute -bottom-8 right-4 size-44 text-white/[0.06]" strokeWidth={1} />

      <div className="relative flex min-h-[190px] flex-col gap-5 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between lg:pt-12">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-white/70"><Icon className="size-3.5" /> {look.label} · {awayLabel(item.at, now)}</p>
          <h2 className="mt-1 break-words text-2xl font-semibold tracking-tight sm:text-3xl">{item.title}</h2>
          <p className="mt-2 text-sm text-white/80">{when}</p>
          {item.note && <p className="mt-1 max-w-xl text-sm text-white/70">{item.note}</p>}
          {item.link && (internal
            ? <Link href={item.link} className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-zinc-900 transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.98]">Open <ArrowRight className="size-4" /></Link>
            : <a href={item.link} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-zinc-900 transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.98]">Open <ArrowRight className="size-4" /></a>)}
        </div>

        {today ? (
          <span className="shrink-0 self-start rounded-xl border border-white/15 bg-white/10 px-5 py-3 text-2xl font-semibold backdrop-blur-sm lg:self-center">Today</span>
        ) : (
          <div className="flex shrink-0 gap-2" role="timer" aria-label={`${left.days} days and ${left.hours} hours to go`}>
            <Tile value={left.days} label="Days" />
            <Tile value={left.hours} label="Hours" />
            <Tile value={left.minutes} label="Min" />
            {!item.allDay && <Tile value={left.seconds} label="Sec" />}
          </div>
        )}
      </div>
    </section>
  );
}

const field = 'w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-brand/50 dark:border-white/10 dark:bg-surface-dark dark:text-white';
const BLANK: NewSpot = { title: '', date: '', time: '', kind: 'event', note: '', link: '' };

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
            <p className="mt-0.5 text-xs text-zinc-500">Add an event or a deadline and everyone sees it, with a countdown, until it has passed. Holidays and plan submission show by themselves.</p>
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
          <button type="submit" disabled={add.isPending || v.title.trim().length < 2 || !v.date} className="inline-flex items-center justify-center gap-1.5 self-end rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"><Plus className="size-3.5" /> {add.isPending ? 'Adding…' : 'Add to Home'}</button>
        </form>

        <div className="mt-5 border-t border-black/5 pt-4 dark:border-white/10">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Showing now · {mine.length}</p>
          {mine.length === 0 ? <p className="mt-2 text-sm text-zinc-500">Nothing added yet.</p> : (
            <ul className="mt-2 flex flex-col gap-2">
              {mine.map((i) => (
                <li key={i.id} className="flex items-center gap-3 rounded-xl border border-black/5 p-3 dark:border-white/10">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-900 dark:text-white">{i.title}</p>
                    <p className="text-xs text-zinc-500">{i.kind === 'deadline' ? 'Deadline' : 'Event'} · {format(new Date(i.at), i.allDay ? 'd MMM yyyy' : 'd MMM yyyy, h:mm a')}</p>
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
 * the year-end card in its season, then events, deadlines, the next holiday and the plan submission countdown.
 * Draws nothing when there is nothing coming (an Admin still gets a thin line to add something).
 */
export function HomeSpotlight({ firstName }: { firstName: string }) {
  const now = useNow();
  const { data } = useSpotlight();
  const [at, setAt] = useState(0);
  const [managing, setManaging] = useState(false);

  const festive = now ? festiveState(now) : null;
  const yearEnd = !!festive && festive.phase !== 'afterglow';
  const items = data?.items ?? [];
  const count = (yearEnd ? 1 : 0) + items.length;
  const index = Math.min(at, Math.max(0, count - 1));
  const go = (d: number) => setAt((index + d + count) % count);

  if (!now) return null;
  const canManage = !!data?.canManage;
  const item = items[index - (yearEnd ? 1 : 0)];

  return (
    <div className="flex flex-col gap-3 empty:hidden">
      {count > 0 && (
        <div className="relative">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={yearEnd && index === 0 ? 'year-end' : item?.id}
              initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2, ease: 'easeOut' }}
              drag={count > 1 ? 'x' : false} dragConstraints={{ left: 0, right: 0 }} dragElastic={0.15}
              onDragEnd={(_, info) => { if (info.offset.x < -60) go(1); else if (info.offset.x > 60) go(-1); }}
            >
              {yearEnd && index === 0 ? <FestiveBanner firstName={firstName} /> : item ? <SpotCard item={item} now={now} /> : null}
            </motion.div>
          </AnimatePresence>

          {(count > 1 || canManage) && (
            <div className="mt-2 flex justify-end lg:absolute lg:right-3 lg:top-3 lg:z-10 lg:mt-0"><div className="flex items-center gap-1 rounded-full border border-white/15 bg-zinc-900/70 p-1 text-white backdrop-blur-sm lg:bg-black/25">
              {count > 1 && (
                <>
                  <button type="button" onClick={() => go(-1)} aria-label="Previous" className="rounded-full p-1 hover:bg-white/15"><ChevronLeft className="size-4" /></button>
                  <span className="flex items-center gap-1 px-0.5" aria-label={`${index + 1} of ${count}`}>
                    {Array.from({ length: count }, (_, i) => (
                      <button key={i} type="button" onClick={() => setAt(i)} aria-label={`Show ${i + 1} of ${count}`} aria-current={i === index} className={cn('h-1.5 rounded-full transition-all', i === index ? 'w-4 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/70')} />
                    ))}
                  </span>
                  <button type="button" onClick={() => go(1)} aria-label="Next" className="rounded-full p-1 hover:bg-white/15"><ChevronRight className="size-4" /></button>
                </>
              )}
              {canManage && <button type="button" onClick={() => setManaging(true)} aria-label="Manage what shows here" title="Manage what shows here" className="rounded-full p-1 hover:bg-white/15"><Settings2 className="size-4" /></button>}
            </div></div>
          )}
        </div>
      )}

      {count === 0 && canManage && (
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
