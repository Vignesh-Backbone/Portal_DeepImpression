'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { Lightbulb, PenLine, Sparkles, X } from 'lucide-react';
import { celebrate } from '@/lib/fun/client';
import { countdownParts, dayOfYear, festiveState, festiveYear, type Festive } from '@/lib/fun/festive';
import { useNewYear } from '@/hooks/useNewYear';

const LIGHTS = ['#F87171', '#FBBF24', '#34D399', '#60A5FA', '#F472B6'];

/** One countdown tile: the number slides up when it changes. */
export function Tile({ value, label }: { value: number; label: string }) {
  const text = String(value).padStart(2, '0');
  return (
    <div className="flex w-[62px] flex-col items-center rounded-xl border border-white/15 bg-white/10 px-2 py-2 backdrop-blur-sm sm:w-[72px]">
      <div className="relative h-8 w-full overflow-hidden sm:h-9">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={text}
            initial={{ y: 18, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -18, opacity: 0 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
            className="absolute inset-0 flex items-center justify-center text-2xl font-semibold tabular-nums text-white sm:text-[28px]"
          >
            {text}
          </motion.span>
        </AnimatePresence>
      </div>
      <span className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-white/60">{label}</span>
    </div>
  );
}

/**
 * The year-end banner. On Home it shows from 20 December to 31 January: Christmas wishes, the countdown to the new
 * year, then "Happy New Year", with the two things to do (write resolutions, tell Backbone what you want next
 * year). `page` is the same banner as the head of the New Year page, shown all year and without the buttons.
 */
export function FestiveBanner({ firstName, page = false }: { firstName: string; page?: boolean }) {
  // The clock is read after mount so the server and the browser draw the same first frame
  const [now, setNow] = useState<Date | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const festive: Festive | null = now ? festiveState(now) : null;
  const year = now ? festiveYear(now) : null;
  const { data } = useNewYear(!!now && (page || !!festive));

  // Confetti once per browser when the year has turned
  const turned = festive?.phase === 'newyear';
  useEffect(() => {
    if (!turned || !year) return;
    try {
      const k = `di-newyear-confetti:${year}`;
      if (localStorage.getItem(k) === '1') return;
      localStorage.setItem(k, '1');
      setTimeout(() => celebrate({ count: 200, spread: 90, y: 200 }), 600);
    } catch { /* storage blocked */ }
  }, [turned, year]);

  const stripKey = year ? `di-newyear-strip:${year}` : '';
  useEffect(() => {
    if (!stripKey) return;
    try { setHidden(localStorage.getItem(stripKey) === '1'); } catch { /* ignore */ }
  }, [stripKey]);

  if (!now || !year) return null;
  if (!page && !festive) return null;

  const mineCount = data?.mine.length ?? 0;

  // After the first week of January, Home keeps only a one-line reminder
  if (!page && festive?.phase === 'afterglow') {
    if (hidden) return null;
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-brand/20 bg-gradient-to-r from-brand/10 via-sky-500/10 to-transparent px-4 py-3">
        <Sparkles className="size-5 shrink-0 text-brand" />
        <p className="min-w-0 flex-1 text-sm text-zinc-800 dark:text-zinc-100">
          <b>{mineCount ? `Your ${year} resolutions are waiting.` : `No ${year} resolutions yet.`}</b>{' '}
          <span className="text-zinc-500">{mineCount ? 'Tick off what you have done.' : 'It takes a minute to write them.'}</span>
        </p>
        <Link href="/new-year" className="shrink-0 rounded-full bg-brand px-3.5 py-1.5 text-xs font-semibold text-white">Open</Link>
        <button onClick={() => { setHidden(true); try { localStorage.setItem(stripKey, '1'); } catch { /* ignore */ } }} aria-label="Dismiss" className="shrink-0 rounded-full p-1 text-zinc-400 hover:bg-black/5 dark:hover:bg-white/10"><X className="size-4" /></button>
      </div>
    );
  }

  return <FestiveHero firstName={firstName} now={now} festive={festive} year={year} page={page} mineCount={mineCount} written={data?.written ?? 0} teamSize={data?.teamSize ?? 0} />;
}

/** The year-end card itself. `guest` is the version a client sees: the greeting and the countdown, nothing to fill in. */
export function FestiveHero({ firstName, now, festive, year, page = false, guest = false, mineCount = 0, written = 0, teamSize = 0 }: {
  firstName: string; now: Date; festive: Festive | null; year: number; page?: boolean; guest?: boolean; mineCount?: number; written?: number; teamSize?: number;
}) {
  const phase = festive?.phase ?? 'afterglow';
  const left = countdownParts((festive?.newYearAt.getTime() ?? 0) - now.getTime());
  const counting = phase === 'christmas' || phase === 'countdown';
  const eyebrow = guest ? (phase === 'newyear' ? 'From all of us at Backbone' : "Season's greetings from Backbone") : phase === 'christmas' ? 'Christmas at Backbone' : counting ? 'Year end at Backbone' : `Backbone · ${year}`;
  const title = phase === 'christmas' ? `Merry Christmas, ${firstName} 🎄`
    : phase === 'countdown' ? `${year} is almost here, ${firstName}`
    : phase === 'newyear' ? `Happy New Year, ${firstName} 🎉`
    : `Your ${year}, ${firstName}`;
  const line = counting ? `${year} begins in`
    : guest ? `Here's to a bigger ${year} for your brand.`
    : `Day ${dayOfYear(now)} of ${year}. ${mineCount ? 'Keep your resolutions in sight.' : 'Write down what you want from it.'}`;

  return (
    <section className="relative overflow-hidden rounded-2xl bg-[linear-gradient(135deg,#0B1026_0%,#16123A_45%,#2B246D_100%)] text-white shadow-lg shadow-indigo-950/20">
      {/* Northern lights drifting behind the text */}
      <div aria-hidden className="pointer-events-none absolute -left-10 -top-24 size-72 animate-blob rounded-full bg-emerald-400/25 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -top-20 right-10 size-80 animate-blob rounded-full bg-sky-400/20 blur-3xl [animation-delay:-5s]" />
      <div aria-hidden className="pointer-events-none absolute -bottom-28 left-1/3 size-72 animate-blob rounded-full bg-fuchsia-500/20 blur-3xl [animation-delay:-9s]" />

      {/* A string of lights along the top edge */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 flex justify-between px-4">
        {Array.from({ length: 18 }, (_, i) => (
          <span
            key={i}
            className="festive-light mt-[-3px] block h-2.5 w-2 rounded-b-full"
            style={{ background: LIGHTS[i % LIGHTS.length], boxShadow: `0 0 10px 2px ${LIGHTS[i % LIGHTS.length]}`, animationDelay: `${(i % 5) * 0.35}s`, transform: `translateY(${Math.round(Math.sin(i * 0.9) * 3 + 3)}px)` }}
          />
        ))}
      </div>

      {/* The year, huge and faint */}
      <span aria-hidden className="pointer-events-none absolute -bottom-10 right-2 select-none text-[150px] font-bold leading-none tracking-tighter text-white/[0.06] sm:text-[200px]">{year}</span>

      {/* Snow settled along the bottom */}
      <svg aria-hidden viewBox="0 0 1200 60" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-8 w-full text-white/10">
        <path fill="currentColor" d="M0 60V34c90-22 170-22 260-6s190 22 290 4 190-26 300-8 230 20 350-2v38z" />
      </svg>

      <div className="relative flex flex-col gap-5 p-6 pt-8 sm:p-8 sm:pt-9 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/70">{eyebrow}</p>
          <h2 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
          <p className="mt-2 text-sm text-white/80">{line}</p>

          {!page && !guest && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/new-year#resolutions" className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-brand transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.98]">
                <PenLine className="size-4" /> {mineCount ? `My resolutions · ${mineCount}` : `Write my ${year} resolutions`}
              </Link>
              <Link href="/new-year#ideas" className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/10 px-4 py-2 text-sm font-semibold text-white backdrop-blur-sm transition-transform duration-150 hover:-translate-y-0.5 hover:bg-white/15 active:scale-[0.98]">
                <Lightbulb className="size-4" /> What should Backbone do in {year}?
              </Link>
            </div>
          )}
          {!guest && written > 0 && (
            <p className="mt-3 text-xs text-white/60">{written} of {teamSize} teammates have written their resolutions.</p>
          )}
        </div>

        {counting && (
          <div className="flex shrink-0 gap-2" role="timer" aria-label={`${left.days} days and ${left.hours} hours until ${year}`}>
            <Tile value={left.days} label="Days" />
            <Tile value={left.hours} label="Hours" />
            <Tile value={left.minutes} label="Min" />
            <Tile value={left.seconds} label="Sec" />
          </div>
        )}
      </div>
    </section>
  );
}

/** The clock, ticking. Null until the page has mounted, so the server and the browser draw the same first frame. */
export function useNow(everyMs = 1000): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/** The client portal's greeting: Christmas, the countdown and the first week of the year. No staff features. */
export function GuestFestive({ firstName }: { firstName: string }) {
  const now = useNow();
  const festive = now ? festiveState(now) : null;
  if (!now || !festive || festive.phase === 'afterglow') return null;
  return <FestiveHero firstName={firstName} now={now} festive={festive} year={festive.year} guest />;
}
