'use client';

import { useEffect, useRef, useState, type ElementType, type ReactNode } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { Bell, BellRing, Cake, Flame, PawPrint, Split } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Card } from '@/components/ui/Card';
import { celebrateAt, useFunSetting } from '@/lib/fun/client';
import { useFunHome, useVoteThisOrThat, type FunHome } from '@/hooks/useFunHome';

// ── Shared header: title + Nexora gradient icon tile ───────────────────────────

function TileHead({ title, subtitle, icon: Icon, tone, right }: { title: string; subtitle?: string; icon: ElementType; tone: string; right?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-zinc-950 dark:text-white">{title}</p>
        {subtitle && <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>}
      </div>
      <div className="flex items-center gap-2">
        {right}
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-black/10 p-0.5 shadow-sm dark:border-white/10">
          <span className={cn('flex size-full items-center justify-center rounded-md bg-gradient-to-br text-white', tone)}><Icon className="size-4" /></span>
        </span>
      </div>
    </div>
  );
}

const DOTS = 'pointer-events-none absolute inset-0 opacity-60 [background-image:radial-gradient(rgba(0,0,0,0.07)_1px,transparent_1px)] [background-size:16px_16px] dark:[background-image:radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)]';

// ── Pixel, the team pet ─────────────────────────────────────────────────────────

const PIXEL_SIZE = [46, 56, 66, 78];

function PixelSvg({ level, sleepy }: { level: number; sleepy: boolean }) {
  return (
    <svg viewBox="0 -14 64 76" aria-hidden className="block h-full w-full">
      {level >= 4 && <g><path d="M21 9 L32 -12 L43 9z" fill="#FBBF24" /><circle cx="32" cy="-12" r="3.6" fill="#F43F5E" /><path d="M24 4 L40 4" stroke="#F43F5E" strokeWidth="2" /></g>}
      {level === 1 ? (
        <g>
          <ellipse cx="32" cy="36" rx="18" ry="22" fill="#F5F0FF" stroke="#2B246D" strokeWidth="2.5" />
          <path d="M18 34 l6 -5 l6 5 l6 -5 l6 5 l6 -5" fill="none" stroke="#2B246D" strokeWidth="2" />
          {!sleepy && <><circle cx="27" cy="42" r="2" fill="#1C1C1E" /><circle cx="37" cy="42" r="2" fill="#1C1C1E" /></>}
        </g>
      ) : (
        <g>
          <path d="M12 38c0-14 9-24 20-24s20 10 20 24v14H12z" fill="#2B246D" />
          <path d="M18 20l-3-13 11 7zM46 20l3-13-11 7z" fill="#2B246D" />
          <path d="M12 46 q20 8 40 0 v6 H12z" fill="#352E7E" />
          {sleepy
            ? <g stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><path d="M20 35h8M36 35h8" /></g>
            : <g><circle cx="24" cy="34" r="5" fill="#fff" /><circle cx="40" cy="34" r="5" fill="#fff" /><circle cx="25" cy="35" r="2.4" fill="#1C1C1E" /><circle cx="41" cy="35" r="2.4" fill="#1C1C1E" /></g>}
          <path d={sleepy ? 'M28 45h8' : 'M27 44q5 5 10 0'} stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          {level >= 3 && <circle cx="18" cy="41" r="2.5" fill="#F9A8D4" opacity=".8" />}
          {level >= 3 && <circle cx="46" cy="41" r="2.5" fill="#F9A8D4" opacity=".8" />}
        </g>
      )}
      {sleepy && <text x="48" y="6" fontSize="11" fontWeight="700" fill="#A1A1AA">z z</text>}
    </svg>
  );
}

export function PixelCard({ data }: { data: FunHome['pixel'] | undefined }) {
  const fun = useFunSetting();
  const [hi, setHi] = useState(false);
  const pet = useRef<HTMLButtonElement>(null);
  if (!data) return <Card className="h-full min-h-[220px] animate-pulse" />;
  const pct = Math.min(100, Math.round((data.closed / Math.max(1, data.goal)) * 100));
  const size = PIXEL_SIZE[data.level - 1];
  const walking = fun && !data.sleepy;

  return (
    <Card className="relative h-full overflow-hidden">
      <div aria-hidden className={DOTS} />
      <div className="relative flex h-full flex-col gap-3 p-5">
        <TileHead title="Pixel, the team pet" subtitle="Eats when anyone finishes a task" icon={PawPrint} tone="from-violet-500 to-purple-600" right={<Link href="/tasks?mine=1" className="text-xs font-medium text-brand hover:underline">Feed it →</Link>} />
        <div className="relative h-[92px] overflow-hidden border-b-2 border-black/10 dark:border-white/10">
          <button
            ref={pet}
            type="button"
            onClick={() => { setHi(true); setTimeout(() => setHi(false), 1600); if (!data.sleepy) celebrateAt(pet.current, { count: 24, spread: 40 }); }}
            aria-label={`Pixel, level ${data.level} ${data.stage}${data.sleepy ? ', sleepy' : ''}`}
            className={cn('absolute bottom-0 left-2', walking && 'animate-[pixel-walk_14s_ease-in-out_infinite_alternate]')}
            style={{ width: size, height: size * 1.18 }}
          >
            <span className={cn('block h-full w-full', walking && 'animate-[pixel-hop_.55s_ease-in-out_infinite_alternate]')}><PixelSvg level={data.level} sleepy={data.sleepy} /></span>
            {hi && <span className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-white dark:bg-white dark:text-zinc-900">{data.sleepy ? 'Zzz… close those overdue tasks' : 'Hi! 💜'}</span>}
          </button>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold text-zinc-950 dark:text-white">Level {data.level} · {data.stage}</span>
          <span className={cn('text-xs font-medium', data.sleepy ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400')}>
            {data.sleepy ? `Sleepy · ${data.overdue} overdue` : 'Happy'}
          </span>
        </div>
        <div>
          <div className="h-2.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10">
            <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-[width] duration-700" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            {data.level >= 4 ? `Goal hit! ${data.closed} tasks this week — Pixel is all grown up.` : `${data.closed} of ${data.goal} team tasks this week · resets Monday`}
          </p>
        </div>
      </div>
    </Card>
  );
}

// ── My streak (private) ─────────────────────────────────────────────────────────

const DAY_STYLE: Record<string, string> = {
  done:   'bg-gradient-to-b from-amber-400 to-orange-500 text-white border-transparent',
  off:    'border-dashed border-zinc-300 text-zinc-400 dark:border-white/15',
  missed: 'bg-zinc-100 text-zinc-400 border-transparent dark:bg-white/5',
  today:  'border-amber-400 text-amber-600 dark:text-amber-400',
  ahead:  'border-zinc-200 text-zinc-300 dark:border-white/10 dark:text-zinc-600',
};

export function StreakCard({ data }: { data: FunHome['streak'] | undefined }) {
  if (!data) return <Card className="h-full min-h-[220px] animate-pulse" />;
  return (
    <Card className="relative h-full overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute -right-14 -top-16 size-48 rounded-full bg-amber-400/20 blur-3xl" />
      <div className="relative flex h-full flex-col gap-3 p-5">
        <TileHead title="Your streak" subtitle="Only you can see this" icon={Flame} tone="from-amber-500 to-orange-600" right={<Link href="/tasks?mine=1" className="text-xs font-medium text-brand hover:underline">My tasks →</Link>} />
        <p className="flex items-baseline gap-2">
          <span className="text-4xl font-semibold tabular-nums tracking-tight text-zinc-950 dark:text-white">{data.days}</span>
          <span className="text-sm text-zinc-500">{data.days === 1 ? 'working day' : 'working days'} in a row</span>
        </p>
        <div className="grid grid-cols-6 gap-1.5">
          {data.week.map((d) => (
            <div key={d.day} title={d.state === 'off' ? 'Leave or holiday — never breaks your streak' : undefined} className={cn('flex h-9 flex-col items-center justify-center rounded-lg border text-[10px] font-semibold', DAY_STYLE[d.state])}>
              {format(new Date(`${d.day}T00:00:00`), 'EEEEE')}
              {d.state === 'done' && <Flame className="size-3" />}
            </div>
          ))}
        </div>
        <p className="mt-auto text-xs text-zinc-500">
          {data.doneToday ? 'Today counts. Nice work! 🔥' : 'Finish one task today to keep it going. Leave, holidays and Sundays never break it.'}
        </p>
      </div>
    </Card>
  );
}

// ── This or that ────────────────────────────────────────────────────────────────

export function ThisOrThatCard({ data }: { data: FunHome['thisOrThat'] | undefined }) {
  const vote = useVoteThisOrThat();
  const box = useRef<HTMLDivElement>(null);
  if (!data) return <Card className="h-full min-h-[220px] animate-pulse" />;
  const total = data.counts[0] + data.counts[1];
  const pa = total ? Math.round((data.counts[0] / total) * 100) : 50;
  const voted = data.myChoice === 0 || data.myChoice === 1;
  const pick = (c: 0 | 1) => { vote.mutate(c); if (!voted) celebrateAt(box.current, { count: 30, spread: 50 }); };

  return (
    <Card className="relative h-full overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute -bottom-16 -left-10 size-48 rounded-full bg-sky-400/20 blur-3xl" />
      <div ref={box} className="relative flex h-full flex-col gap-3 p-5">
        <TileHead title="This or that" subtitle="A new question every Monday" icon={Split} tone="from-cyan-500 to-blue-600" />
        <div className="grid grid-cols-2 gap-2">
          {[data.a, data.b].map((label, i) => (
            <button
              key={label}
              onClick={() => pick(i as 0 | 1)}
              aria-pressed={data.myChoice === i}
              className={cn('rounded-xl border px-3 py-3 text-sm font-semibold transition-all active:scale-[0.97]',
                data.myChoice === i
                  ? 'border-brand bg-brand text-white shadow-sm'
                  : 'border-black/10 bg-white text-zinc-800 hover:border-brand/40 hover:shadow-sm dark:border-white/10 dark:bg-white/5 dark:text-zinc-100')}
            >
              {label}
            </button>
          ))}
        </div>
        {voted ? (
          <div>
            <div className="flex h-7 overflow-hidden rounded-lg text-[11px] font-semibold">
              <div className="flex items-center bg-brand px-2 text-white transition-[width] duration-500" style={{ width: `${Math.max(pa, 12)}%` }}>{pa}%</div>
              <div className="flex flex-1 items-center justify-end bg-sky-500 px-2 text-white">{100 - pa}%</div>
            </div>
            <p className="mt-1.5 text-xs text-zinc-500">{total} {total === 1 ? 'vote' : 'votes'} so far. Tap the other one to change your mind.</p>
          </div>
        ) : (
          <p className="mt-auto text-xs text-zinc-500">Vote to see what the team picked.</p>
        )}
      </div>
    </Card>
  );
}

// ── Birthday countdown (Instagram-style sticker) ────────────────────────────────

export function BirthdayCountdownCard({ next }: { next: FunHome['birthdays']['next'] | undefined }) {
  const [now, setNow] = useState(() => Date.now());
  const [remind, setRemind] = useState(false);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  useEffect(() => {
    if (!next) return;
    try { setRemind(localStorage.getItem(`di-bday-remind:${next.userId}:${next.date}`) === '1'); } catch { /* ignore */ }
  }, [next]);
  if (!next) return null;

  // Midnight IST on the birthday
  const target = Date.parse(`${next.date}T00:00:00+05:30`);
  let s = Math.max(0, Math.floor((target - now) / 1000));
  const d = Math.floor(s / 86400); s %= 86400;
  const h = Math.floor(s / 3600); s %= 3600;
  const m = Math.floor(s / 60); const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const first = next.name.split(' ')[0];
  const toggle = () => {
    const v = !remind; setRemind(v);
    try { localStorage.setItem(`di-bday-remind:${next.userId}:${next.date}`, v ? '1' : '0'); } catch { /* ignore */ }
  };

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex items-center gap-3 bg-gradient-to-r from-[#F58529] via-[#DD2A7B] to-[#8134AF] px-4 py-3 text-white">
        {next.avatarUrl
          ? <img src={next.avatarUrl} alt="" className="size-9 rounded-full object-cover ring-2 ring-white/70" />
          : <span className="flex size-9 items-center justify-center rounded-full bg-white/20 text-sm font-semibold ring-2 ring-white/50">{first.charAt(0)}</span>}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{first}&apos;s birthday 🎂</p>
          <p className="text-[11px] text-white/80">{format(new Date(`${next.date}T00:00:00`), 'EEEE, d MMMM')}</p>
        </div>
        <Cake className="ml-auto size-5 shrink-0 text-white/80" />
      </div>
      <div className="grid grid-cols-4 gap-1.5 px-4 pt-4">
        {[['Days', d], ['Hours', h], ['Mins', m], ['Secs', sec]].map(([label, v]) => (
          <div key={label as string} className="text-center">
            <p className="rounded-lg bg-zinc-100 py-1.5 text-2xl font-semibold tabular-nums text-zinc-950 dark:bg-white/5 dark:text-white">{pad(v as number)}</p>
            <p className="mt-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">{label}</p>
          </div>
        ))}
      </div>
      <div className="p-4">
        <button onClick={toggle} aria-pressed={remind} className={cn('flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition-colors', remind ? 'bg-brand text-white' : 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200 dark:bg-white/5 dark:text-zinc-100 dark:hover:bg-white/10')}>
          {remind ? <><BellRing className="size-4" /> You&apos;ll see it first thing on the day</> : <><Bell className="size-4" /> Remind me</>}
        </button>
        <p className="mt-2 text-center text-[11px] text-zinc-500">{first} can&apos;t see this countdown — keep it a surprise 🤫</p>
      </div>
    </Card>
  );
}

/** Load once and hand each tile its slice. */
export function useFunTiles() {
  return useFunHome();
}
