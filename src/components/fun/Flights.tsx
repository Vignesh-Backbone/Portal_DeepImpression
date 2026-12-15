'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, Plane, Video } from 'lucide-react';
import { cn } from '@/lib/utils';
import { funEnabled } from '@/lib/fun/client';
import type { Meeting } from '@/lib/google/calendar';

export interface CalendarToday { ready: boolean; connected: boolean; canCreate?: boolean; email: string | null; meetings: Meeting[]; error?: string }

export function useCalendarToday() {
  return useQuery({
    queryKey: ['me', 'calendar', 'today'],
    queryFn: async (): Promise<CalendarToday> => {
      const r = await fetch('/api/me/calendar/today');
      if (!r.ok) throw new Error('Could not load your calendar');
      return ((await r.json()) as { data: CalendarToday }).data;
    },
    staleTime: 2 * 60_000,
    refetchInterval: 5 * 60_000,
  });
}

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

export type FlightStatus = 'landed' | 'in-air' | 'last-call' | 'boarding' | 'on-time';

export function flightStatus(m: Meeting, now: number): FlightStatus {
  const s = Date.parse(m.start), e = Date.parse(m.end);
  if (now >= e) return 'landed';
  if (now >= s) return 'in-air';
  const mins = (s - now) / 60_000;
  return mins <= 2 ? 'last-call' : mins <= 10 ? 'boarding' : 'on-time';
}

const STATUS_LABEL: Record<FlightStatus, string> = { landed: 'Landed', 'in-air': 'In the air', 'last-call': 'Last call', boarding: 'Boarding', 'on-time': 'On time' };
const STATUS_STYLE: Record<FlightStatus, string> = {
  landed: 'bg-zinc-200 text-zinc-600 dark:bg-white/10 dark:text-zinc-400',
  'in-air': 'bg-sky-500 text-white',
  'last-call': 'bg-rose-500 text-white animate-pulse',
  boarding: 'bg-emerald-500 text-white',
  'on-time': 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
};
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
const code = (title: string) => (title.replace(/[^A-Za-z ]/g, '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 3) || 'MTG').toUpperCase();
const inLabel = (start: string, now: number) => {
  const m = Math.round((Date.parse(start) - now) / 60_000);
  return m <= 0 ? 'now' : m < 60 ? `in ${m}m` : `in ${Math.floor(m / 60)}h ${m % 60}m`;
};

/** A plane towing a banner across the screen, once per meeting, when boarding starts. */
function Flyby({ text, onDone }: { text: string; onDone: () => void }) {
  useEffect(() => { const t = setTimeout(onDone, 7200); return () => clearTimeout(t); }, [onDone]);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-16 z-[75] h-16 overflow-hidden">
      <div className="absolute left-0 top-2 flex items-center whitespace-nowrap animate-[flyby_7s_linear_forwards]">
        <span className="rounded-l bg-amber-300 px-4 py-2 text-sm font-bold text-zinc-900 shadow-md dark:text-gray-100">{text}</span>
        <span className="w-6 border-t-2 border-zinc-500" />
        <Plane className="size-10 rotate-45 fill-brand text-brand" />
      </div>
    </div>,
    document.body,
  );
}

/** Top bar: your next meeting as a boarding chip, an hour before it starts. Click for the boarding pass. */
export function FlightChip() {
  const { data } = useCalendarToday();
  const now = useNow(15_000);
  const [open, setOpen] = useState(false);
  const [flyby, setFlyby] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const next = data?.meetings.find((m) => Date.parse(m.end) > now) ?? null;
  const status = next ? flightStatus(next, now) : null;
  const soon = next && (status !== 'on-time' || Date.parse(next.start) - now <= 60 * 60_000);

  useEffect(() => {
    if (!next || (status !== 'boarding' && status !== 'last-call')) return;
    const k = `di-flyby:${next.id}:${next.start}`;
    try {
      if (localStorage.getItem(k)) return;
      localStorage.setItem(k, '1');
    } catch { return; }
    if (funEnabled()) setFlyby(`✈ ${next.title} boards ${inLabel(next.start, now)}`);
  }, [next, status, now]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!next || !soon || !status) return null;
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn('flex max-w-[15rem] items-center gap-2 rounded-full border py-1 pl-1.5 pr-3 text-xs font-medium transition-colors',
          status === 'last-call' ? 'border-rose-400/50 bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
            : status === 'boarding' || status === 'in-air' ? 'border-emerald-400/50 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
            : 'border-black/10 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:bg-white/5 dark:text-zinc-200')}
        aria-label={`Next meeting: ${next.title} at ${hhmm(next.start)}, ${STATUS_LABEL[status]}`}
      >
        <span className={cn('flex size-6 items-center justify-center rounded-full', STATUS_STYLE[status])}><Plane className="size-3.5" /></span>
        <span className="hidden truncate sm:inline">{next.title}</span>
        <span className="shrink-0 tabular-nums">{status === 'in-air' ? 'now' : inLabel(next.start, now)}</span>
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-2xl bg-[#FFFDF8] text-zinc-900 shadow-2xl ring-1 ring-black/10 dark:text-gray-100">
          <div className="flex items-center justify-between bg-gradient-to-r from-brand to-fuchsia-600 px-4 py-2 text-[10px] font-bold tracking-[0.16em] text-white">
            <span>BOARDING PASS</span><span className={cn('rounded px-1.5 py-0.5 text-[10px]', STATUS_STYLE[status])}>{STATUS_LABEL[status].toUpperCase()}</span>
          </div>
          <div className="p-4">
            <div className="flex items-center gap-3">
              <div><p className="text-2xl font-black tracking-tight">DESK</p><p className="text-[10px] text-zinc-500">Your chair</p></div>
              <div className="relative flex-1 border-t-2 border-dashed border-zinc-300"><Plane className="absolute -top-2.5 left-1/2 size-5 -translate-x-1/2 rotate-45 fill-brand text-brand" /></div>
              <div className="text-right"><p className="text-2xl font-black tracking-tight">{code(next.title)}</p><p className="max-w-[7rem] truncate text-[10px] text-zinc-500">{next.title}</p></div>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
              <div><p className="text-[10px] text-zinc-500">Departs</p><p className="font-mono font-bold">{hhmm(next.start)}</p></div>
              <div><p className="text-[10px] text-zinc-500">Lands</p><p className="font-mono font-bold">{hhmm(next.end)}</p></div>
              <div><p className="text-[10px] text-zinc-500">Gate</p><p className="truncate font-mono font-bold">{next.meetLink ? 'Meet' : next.location ? 'Room' : '–'}</p></div>
            </div>
            {next.organizer && <p className="mt-2 truncate text-[11px] text-zinc-500">Captain: {next.organizer}{next.attendees ? ` · ${next.attendees} passengers` : ''}</p>}
            {next.location && !next.meetLink && <p className="mt-1 truncate text-[11px] text-zinc-500">{next.location}</p>}
            {next.meetLink
              ? <a href={next.meetLink} target="_blank" rel="noreferrer" className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-zinc-900 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800"><Video className="size-4" /> Board now</a>
              : <p className="mt-4 rounded-xl bg-zinc-100 py-2.5 text-center text-xs text-zinc-500">No video link on this meeting</p>}
          </div>
          <div aria-hidden className="h-3 bg-[repeating-linear-gradient(90deg,#18181b_0_2px,transparent_2px_5px,#18181b_5px_6px,transparent_6px_9px)] opacity-80" />
        </div>
      )}
      {flyby && <Flyby text={flyby} onDone={() => setFlyby(null)} />}
    </div>
  );
}

/** Characters that flip into place like an airport board. */
function Flap({ text, width, className }: { text: string; width: number; className?: string }) {
  const target = text.toUpperCase().padEnd(width).slice(0, width);
  const [shown, setShown] = useState(target);
  useEffect(() => {
    if (!funEnabled()) { setShown(target); return; }
    const CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:';
    let n = 0;
    const id = setInterval(() => {
      n++;
      setShown(target.split('').map((c, i) => (n > 3 + i * 0.6 || c === ' ' ? c : CH[(Math.random() * CH.length) | 0])).join(''));
      if (n > 3 + width * 0.6) { clearInterval(id); setShown(target); }
    }, 55);
    return () => clearInterval(id);
  }, [target, width]);
  return (
    <span className={cn('inline-flex', className)}>
      {shown.split('').map((c, i) => (
        <span key={i} className="relative mr-px inline-block w-[0.95em] rounded-[2px] bg-[#241E33] text-center font-mono leading-[1.6] after:absolute after:inset-x-0 after:top-1/2 after:h-px after:bg-black/60">{c === ' ' ? ' ' : c}</span>
      ))}
    </span>
  );
}

/** Home: today's meetings as an airport departures board. */
export function DeparturesBoard() {
  const { data, isLoading } = useCalendarToday();
  const now = useNow(30_000);
  if (isLoading) return <div className="h-48 animate-pulse rounded-2xl bg-[#16121F]" />;
  if (!data) return null;

  return (
    <section className="overflow-hidden rounded-2xl bg-[#16121F] p-4 text-[#FFE9A8] shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <p className="flex items-center gap-2 font-mono text-xs font-bold tracking-[0.18em]"><Plane className="size-4 rotate-45" /> TODAY&apos;S DEPARTURES</p>
        {data.connected && data.email && <span className="truncate pl-2 text-[10px] text-[#A69DBD]">{data.email}</span>}
      </div>
      {!data.connected ? (
        <div className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-zinc-200">
          <p className="font-semibold text-white">Turn your meetings into flights ✈</p>
          <p className="mt-1 text-xs text-zinc-400">{data.ready ? 'Connect your Google Calendar (read-only) and your meetings board here, with a boarding pass and a "Board now" button 10 minutes before.' : 'An admin needs to finish the Google sign-in setup first.'}</p>
          {data.ready && <Link href="/settings?tab=calendar" className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#FFE9A8] px-3 py-1.5 text-xs font-semibold text-zinc-900 dark:text-gray-100"><CalendarPlus className="size-3.5" /> Connect Google Calendar</Link>}
        </div>
      ) : data.error ? (
        <p className="text-sm text-zinc-300">{data.error}</p>
      ) : data.meetings.length === 0 ? (
        <p className="py-4 text-center font-mono text-sm tracking-widest text-[#A69DBD]">NO FLIGHTS TODAY · CLEAR SKIES</p>
      ) : (
        <div className="space-y-1.5 overflow-x-auto text-[13px]">
          {data.meetings.map((m) => {
            const st = flightStatus(m, now);
            const color = st === 'landed' ? 'text-[#A69DBD]' : st === 'last-call' ? 'text-rose-300' : st === 'boarding' || st === 'in-air' ? 'text-[#7CF0A9]' : '';
            const row = (
              <span className="flex items-center gap-2 whitespace-nowrap">
                <Flap text={hhmm(m.start)} width={5} />
                <Flap text={m.title} width={14} />
                <Flap text={STATUS_LABEL[st]} width={10} className={color} />
              </span>
            );
            return m.meetLink && st !== 'landed'
              ? <a key={m.id} href={m.meetLink} target="_blank" rel="noreferrer" title={`${m.title} — join`} className="block rounded hover:bg-white/5">{row}</a>
              : <div key={m.id}>{row}</div>;
          })}
        </div>
      )}
    </section>
  );
}
