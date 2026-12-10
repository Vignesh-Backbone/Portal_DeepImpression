'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, Gift, Play, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { celebrate } from '@/lib/fun/client';

export interface WrappedData {
  period: 'month' | 'year'; label: string; from: string; to: string;
  finished: number; onTimePct: number | null;
  busiestDay: { name: string; count: number } | null;
  powerHour: { label: string; count: number } | null;
  topClient: { name: string; count: number } | null;
  clients: number; reviewed: number; comments: number; daysIn: number;
  personality: { name: string; line: string };
}

export function useWrapped(period: 'month' | 'year', enabled = true) {
  return useQuery({
    queryKey: ['fun', 'wrapped', period],
    enabled,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<WrappedData> => {
      const r = await fetch(`/api/fun/wrapped?period=${period}`);
      if (!r.ok) throw new Error('Could not load your Wrapped');
      return ((await r.json()) as { data: WrappedData }).data;
    },
  });
}

/** Counts up to the number when the slide appears. */
function CountUp({ to, suffix = '' }: { to: number; suffix?: string }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0; const t0 = performance.now();
    const tick = (now: number) => { const p = Math.min(1, (now - t0) / 900); setV(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{v}{suffix}</>;
}

interface Slide { bg: string; kicker: string; big: ReactNode; sub?: ReactNode }

function slidesFor(d: WrappedData, first: string): Slide[] {
  const s: Slide[] = [
    { bg: 'from-brand via-violet-600 to-fuchsia-600', kicker: `${first}, your ${d.label}`, big: 'Wrapped', sub: 'Tap the right side to go on, hold to pause.' },
    { bg: 'from-amber-400 via-orange-500 to-rose-500', kicker: 'You finished', big: <><CountUp to={d.finished} /> {d.finished === 1 ? 'task' : 'tasks'}</>, sub: d.onTimePct !== null ? `${d.onTimePct}% of the ones with a due date were on time.` : 'Every one of them counts.' },
  ];
  if (d.busiestDay) s.push({ bg: 'from-sky-400 via-blue-500 to-indigo-600', kicker: 'Your power day', big: d.busiestDay.name, sub: d.powerHour ? `And ${d.powerHour.label} is when you finish the most.` : `${d.busiestDay.count} tasks wrapped up on ${d.busiestDay.name}s.` });
  if (d.topClient) s.push({ bg: 'from-emerald-400 via-teal-500 to-cyan-600', kicker: 'Your top client', big: d.topClient.name, sub: `${d.topClient.count} tasks for them${d.clients > 1 ? `, across ${d.clients} clients in total` : ''}.` });
  s.push({ bg: 'from-fuchsia-500 via-pink-500 to-rose-500', kicker: 'Behind the scenes', big: <><CountUp to={d.daysIn} /> days in</>, sub: `${d.comments} comment${d.comments === 1 ? '' : 's'} written${d.reviewed ? ` and ${d.reviewed} teammate task${d.reviewed === 1 ? '' : 's'} reviewed` : ''}.` });
  s.push({ bg: 'from-violet-700 via-purple-700 to-fuchsia-700', kicker: 'Your work personality', big: d.personality.name, sub: d.personality.line });
  return s;
}

const DURATION = 4500;

/** The story player: full screen, progress bars, auto-advance, tap to move, hold to pause. */
export function WrappedStory({ open, onClose, period, firstName }: { open: boolean; onClose: () => void; period: 'month' | 'year'; firstName: string }) {
  const { data, isLoading, isError } = useWrapped(period, open);
  const [i, setI] = useState(0);
  const [t, setT] = useState(0);
  const paused = useRef(false);
  const slides = data ? slidesFor(data, firstName) : [];
  const total = slides.length + 1; // + summary

  useEffect(() => { if (open) { setI(0); setT(0); } }, [open]);
  useEffect(() => {
    if (!open || !data) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = now - last; last = now;
      if (!paused.current) setT((v) => v + dt);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, data]);
  useEffect(() => {
    if (t < DURATION) return;
    if (i < total - 1) { setI(i + 1); setT(0); } else setT(DURATION);
  }, [t, i, total]);
  useEffect(() => { if (open && data && i === total - 1) celebrate({ count: 120 }); }, [i, total, open, data]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') { setI((x) => Math.min(total - 1, x + 1)); setT(0); }
      if (e.key === 'ArrowLeft') { setI((x) => Math.max(0, x - 1)); setT(0); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, total]);

  if (!open || typeof document === 'undefined') return null;
  const go = (d: number) => { setI((x) => Math.max(0, Math.min(total - 1, x + d))); setT(0); };
  const slide = slides[i];
  const isSummary = data && i === total - 1;

  const copy = async () => {
    if (!data) return;
    const text = `My ${data.label} Wrapped at Backbone: ${data.finished} tasks finished${data.onTimePct !== null ? ` (${data.onTimePct}% on time)` : ''}${data.busiestDay ? `, power day ${data.busiestDay.name}` : ''}${data.topClient ? `, top client ${data.topClient.name}` : ''}. Personality: ${data.personality.name} ✨`;
    try { await navigator.clipboard.writeText(text); toast.success('Copied — paste it in Slack!'); } catch { toast.error('Could not copy'); }
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Your Wrapped" className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm">
      <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 z-10 flex size-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"><X className="size-5" /></button>
      <div
        className={cn('relative flex aspect-[9/16] w-full max-w-[380px] select-none flex-col overflow-hidden rounded-3xl bg-gradient-to-br text-white shadow-2xl transition-[background] duration-500',
          isSummary ? 'from-zinc-900 via-violet-950 to-zinc-900' : slide ? slide.bg : 'from-zinc-800 to-zinc-900')}
        onPointerDown={() => { paused.current = true; }}
        onPointerUp={() => { paused.current = false; }}
        onPointerLeave={() => { paused.current = false; }}
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-20 [background-image:repeating-radial-gradient(circle_at_100%_0%,transparent_0_26px,white_26px_27px)]" />
        {/* Progress bars */}
        <div className="relative z-10 flex gap-1 px-3 pt-3">
          {Array.from({ length: data ? total : 1 }, (_, n) => (
            <span key={n} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
              <span className="block h-full bg-white" style={{ width: `${n < i ? 100 : n > i ? 0 : Math.min(100, (t / DURATION) * 100)}%` }} />
            </span>
          ))}
        </div>

        <div key={i} className="relative z-0 flex flex-1 flex-col justify-center gap-3 px-7 animate-[fade-in-up_0.45s_ease-out_both]">
          {isLoading && <p className="text-center text-white/80">Putting your story together…</p>}
          {isError && <p className="text-center text-white/80">Could not load your Wrapped. Try again in a moment.</p>}
          {slide && !isSummary && (
            <>
              <p className="text-sm font-medium text-white/80">{slide.kicker}</p>
              <p className="text-5xl font-bold leading-[1.02] tracking-tight [overflow-wrap:anywhere]">{slide.big}</p>
              {slide.sub && <p className="text-base text-white/85">{slide.sub}</p>}
            </>
          )}
          {isSummary && data && (
            <>
              <p className="text-sm font-medium text-white/70">{data.label} at a glance</p>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  ['Tasks finished', String(data.finished)],
                  ['On time', data.onTimePct !== null ? `${data.onTimePct}%` : '–'],
                  ['Power day', data.busiestDay?.name ?? '–'],
                  ['Days in', String(data.daysIn)],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-2xl bg-white/10 p-3 backdrop-blur-sm">
                    <p className="text-xl font-bold leading-tight [overflow-wrap:anywhere]">{v}</p>
                    <p className="text-xs text-white/70">{k}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-2xl bg-gradient-to-r from-brand to-fuchsia-600 p-3">
                <p className="text-xs text-white/80">Personality</p>
                <p className="text-lg font-bold">{data.personality.name}</p>
              </div>
              <button onClick={copy} className="relative z-20 mt-1 inline-flex items-center justify-center gap-2 rounded-full bg-white py-2.5 text-sm font-semibold text-zinc-900 dark:text-gray-100"><Copy className="size-4" /> Copy to share in Slack</button>
            </>
          )}
        </div>

        {/* Tap zones */}
        {!isSummary && <button aria-label="Previous" onClick={() => go(-1)} className="absolute bottom-0 left-0 top-10 z-10 w-1/3" />}
        {!isSummary && <button aria-label="Next" onClick={() => go(1)} className="absolute bottom-0 right-0 top-10 z-10 w-2/3" />}
        {isSummary && <button aria-label="Previous" onClick={() => go(-1)} className="absolute left-0 top-10 z-10 h-24 w-1/3" />}
      </div>
    </div>,
    document.body,
  );
}

/** Profile card: play last month's or this year's Wrapped. */
export function WrappedCard({ firstName }: { firstName: string }) {
  const [open, setOpen] = useState<null | 'month' | 'year'>(null);
  const month = useWrapped('month');
  return (
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand via-violet-600 to-fuchsia-600 p-5 text-white">
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-20 [background-image:repeating-radial-gradient(circle_at_100%_0%,transparent_0_22px,white_22px_23px)]" />
      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-white/80"><Gift className="size-3.5" /> Backbone Wrapped</p>
          <p className="mt-1 text-lg font-semibold">{month.data ? `Your ${month.data.label} story is ready` : 'Your story, from your own work'}</p>
          <p className="text-sm text-white/80">{month.data ? `${month.data.finished} tasks, ${month.data.daysIn} days in, and your work personality.` : 'Tasks, power day, top client and more.'}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setOpen('month')} className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-violet-700 shadow-sm active:scale-[0.97] dark:text-violet-300"><Play className="size-4" /> Last month</button>
          <button onClick={() => setOpen('year')} className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold backdrop-blur-sm hover:bg-white/25">This year</button>
        </div>
      </div>
      <WrappedStory open={open !== null} onClose={() => setOpen(null)} period={open ?? 'month'} firstName={firstName} />
    </section>
  );
}

/** Home: on the first week of a month, a slim "your Wrapped is ready" banner (dismissable). */
export function WrappedReadyBanner({ firstName }: { firstName: string }) {
  const [show, setShow] = useState(false);
  const [open, setOpen] = useState(false);
  const key = `di-wrapped-seen:${new Date().toISOString().slice(0, 7)}`;
  useEffect(() => {
    const day = Number(new Date(Date.now() + 330 * 60_000).toISOString().slice(8, 10));
    try { setShow(day <= 7 && localStorage.getItem(key) !== '1'); } catch { setShow(false); }
  }, [key]);
  const dismiss = () => { setShow(false); try { localStorage.setItem(key, '1'); } catch { /* ignore */ } };
  if (!show) return null;
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-brand/20 bg-gradient-to-r from-brand/10 via-fuchsia-500/10 to-transparent px-4 py-3">
      <Gift className="size-5 shrink-0 text-brand" />
      <p className="min-w-0 flex-1 text-sm text-zinc-800 dark:text-zinc-100"><b>Your Wrapped for last month is ready.</b> <span className="text-zinc-500">A 30-second story of your work.</span></p>
      <button onClick={() => { setOpen(true); }} className="shrink-0 rounded-full bg-brand px-3.5 py-1.5 text-xs font-semibold text-white">Play</button>
      <button onClick={dismiss} aria-label="Dismiss" className="shrink-0 rounded-full p-1 text-zinc-400 hover:bg-black/5 dark:hover:bg-white/10"><X className="size-4" /></button>
      <WrappedStory open={open} onClose={() => { setOpen(false); dismiss(); }} period="month" firstName={firstName} />
    </div>
  );
}
