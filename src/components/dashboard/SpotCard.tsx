'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { format } from 'date-fns';
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Hourglass, PartyPopper, Tag } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FestiveHero, Tile, useNow } from '@/components/fun/FestiveBanner';
import { countdownParts, festiveState } from '@/lib/fun/festive';
import { awayLabel, daysAway, type SpotItem, type SpotKind } from '@/lib/spotlight';

export const LOOK: Record<SpotKind, { label: string; icon: React.ElementType; bg: string; glow: string }> = {
  event:    { label: 'Coming up',       icon: CalendarDays,  bg: 'bg-[linear-gradient(135deg,#0B1026_0%,#1E1B4B_45%,#3730A3_100%)]', glow: 'bg-sky-400/25' },
  deadline: { label: 'Deadline',        icon: Hourglass,     bg: 'bg-[linear-gradient(135deg,#1F0A1A_0%,#4A1235_45%,#9F1239_100%)]', glow: 'bg-amber-400/25' },
  holiday:  { label: 'Holiday',         icon: PartyPopper,   bg: 'bg-[linear-gradient(135deg,#052E2B_0%,#065F46_45%,#0F766E_100%)]', glow: 'bg-lime-300/25' },
  plan:     { label: 'Plan submission', icon: ClipboardList, bg: 'bg-[linear-gradient(135deg,#1C1206_0%,#78350F_45%,#B45309_100%)]', glow: 'bg-yellow-300/25' },
  sale:     { label: 'Sale event',      icon: Tag,           bg: 'bg-[linear-gradient(135deg,#1A0B2E_0%,#7C2D12_45%,#EA580C_100%)]', glow: 'bg-fuchsia-400/25' },
};

/** One event, deadline, holiday or plan countdown, drawn in the same family as the year-end card. */
export function SpotCard({ item, now, children, when: whenText }: { item: SpotItem; now: Date; children?: React.ReactNode; when?: string }) {
  const look = LOOK[item.kind];
  const Icon = look.icon;
  const at = new Date(item.at);
  const left = countdownParts(at.getTime() - now.getTime());
  const today = item.allDay && daysAway(item.at, now) <= 0;
  const when = whenText ?? `${format(at, 'EEEE, d MMMM yyyy')}${item.allDay ? '' : ` · ${format(at, 'h:mm a')}`}`;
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
      {children && <div className="relative border-t border-white/10 bg-black/15 px-6 py-4 sm:px-8">{children}</div>}
    </section>
  );
}

export interface Slide { key: string; node: React.ReactNode }

/** One card at a time with arrows, dots and a swipe when there are several. `tools` sits beside the arrows. */
export function Carousel({ slides, tools }: { slides: Slide[]; tools?: React.ReactNode }) {
  const [at, setAt] = useState(0);
  const count = slides.length;
  if (count === 0) return null;
  const index = Math.min(at, count - 1);
  const go = (d: number) => setAt((index + d + count) % count);
  const slide = slides[index];

  return (
    <div className="relative">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={slide.key}
          initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2, ease: 'easeOut' }}
          drag={count > 1 ? 'x' : false} dragConstraints={{ left: 0, right: 0 }} dragElastic={0.15}
          onDragEnd={(_, info) => { if (info.offset.x < -60) go(1); else if (info.offset.x > 60) go(-1); }}
        >
          {slide.node}
        </motion.div>
      </AnimatePresence>

      {(count > 1 || tools) && (
        <div className="mt-2 flex justify-end lg:absolute lg:right-3 lg:top-3 lg:z-10 lg:mt-0">
          <div className="flex items-center gap-1 rounded-full border border-white/15 bg-zinc-900/70 p-1 text-white backdrop-blur-sm lg:bg-black/25">
            {count > 1 && (
              <>
                <button type="button" onClick={() => go(-1)} aria-label="Previous" className="rounded-full p-1 hover:bg-white/15"><ChevronLeft className="size-4" /></button>
                <span className="flex items-center gap-1 px-0.5" aria-label={`${index + 1} of ${count}`}>
                  {slides.map((s, i) => (
                    <button key={s.key} type="button" onClick={() => setAt(i)} aria-label={`Show ${i + 1} of ${count}`} aria-current={i === index} className={cn('h-1.5 rounded-full transition-all', i === index ? 'w-4 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/70')} />
                  ))}
                </span>
                <button type="button" onClick={() => go(1)} aria-label="Next" className="rounded-full p-1 hover:bg-white/15"><ChevronRight className="size-4" /></button>
              </>
            )}
            {tools}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The slot on a client's home: the season's greeting in its weeks, then what Backbone marked for clients and the
 * days the team is off. The items come from the server with the page; nothing here calls a staff address.
 */
export function GuestSpotlight({ firstName, items }: { firstName: string; items: SpotItem[] }) {
  const now = useNow();
  if (!now) return null;
  const festive = festiveState(now);
  const slides: Slide[] = [
    ...(festive && festive.phase !== 'afterglow' ? [{ key: 'year-end', node: <FestiveHero firstName={firstName} now={now} festive={festive} year={festive.year} guest /> }] : []),
    ...items.filter((i) => (i.allDay ? daysAway(i.at, now) >= 0 : Date.parse(i.at) > now.getTime())).map((i) => ({ key: i.id, node: <SpotCard item={i} now={now} /> })),
  ].sort((a, b) => Number(b.key.startsWith('sale:')) - Number(a.key.startsWith('sale:')));
  return <Carousel slides={slides} />;
}
