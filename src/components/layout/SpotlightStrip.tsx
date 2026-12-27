'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useNow } from '@/components/fun/FestiveBanner';
import { LOOK } from '@/components/dashboard/SpotCard';
import { countdownParts, festiveState } from '@/lib/fun/festive';
import { istDayKey } from '@/lib/fun/home';
import { awayLabel, daysAway } from '@/lib/spotlight';
import { useSpotlight } from '@/hooks/useSpotlight';

interface Line { key: string; icon: React.ElementType; bg: string; label: string; title: string; at: Date | null; allDay: boolean; href: string }

const HIDE_KEY = 'di-spot-strip';
const short = (ms: number) => { const p = countdownParts(ms); return p.days > 0 ? `${p.days}d ${p.hours}h left` : p.hours > 0 ? `${p.hours}h ${p.minutes}m left` : `${p.minutes}m left`; };

/**
 * The Home spotlight as one line at the top of the other main staff pages (My Time, Tasks, People…), so a coming
 * event, deadline, holiday or the plan countdown is seen wherever someone works. Same items as Home, nearest
 * first. Not on Home (the full slot is there), not on inner pages, and "×" puts it away for the day.
 */
export function SpotlightStrip() {
  const pathname = usePathname() ?? '';
  const onMainPage = /^\/[^/]+$/.test(pathname) && pathname !== '/dashboard' && pathname !== '/new-year';
  const now = useNow(30_000);
  const { data } = useSpotlight(onMainPage);
  const [at, setAt] = useState(0);
  const [hiddenDay, setHiddenDay] = useState<string | null>(null);
  useEffect(() => { try { setHiddenDay(localStorage.getItem(HIDE_KEY)); } catch { /* storage blocked */ } }, []);

  if (!onMainPage || !now) return null;
  const today = istDayKey(now);
  if (hiddenDay === today) return null;

  const festive = festiveState(now);
  const lines: Line[] = [
    ...(festive && festive.phase !== 'afterglow' && !(data?.items ?? []).some((i) => i.kind === 'sale') ? [{
      key: 'year-end', icon: Sparkles, bg: 'bg-[linear-gradient(135deg,#0B1026_0%,#16123A_45%,#2B246D_100%)]', label: 'Year end',
      title: festive.phase === 'christmas' ? `Merry Christmas. ${festive.year} is on its way` : festive.phase === 'countdown' ? `${festive.year} is almost here` : `Happy New Year ${festive.year}`,
      at: festive.phase === 'newyear' ? null : festive.newYearAt, allDay: false, href: '/new-year',
    }] : []),
    ...(data?.items ?? []).map((i): Line => ({ key: i.id, icon: LOOK[i.kind].icon, bg: LOOK[i.kind].bg, label: LOOK[i.kind].label, title: i.title, at: new Date(i.at), allDay: i.allDay, href: i.link ?? '/dashboard' })),
  ];
  if (lines.length === 0) return null;

  const index = Math.min(at, lines.length - 1);
  const line = lines[index];
  const Icon = line.icon;
  const go = (d: number) => setAt((index + d + lines.length) % lines.length);
  const when = !line.at ? '' : line.allDay || daysAway(line.at.toISOString(), now) > 1 ? awayLabel(line.at.toISOString(), now) : short(line.at.getTime() - now.getTime());
  const inner = (
    <>
      <span className="hidden shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/65 sm:inline">{line.label}</span>
      <span className="min-w-0 truncate font-medium">{line.title}</span>
      {when && <span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-xs font-semibold tabular-nums">{when}</span>}
      <ArrowRight className="size-3.5 shrink-0 opacity-70" />
    </>
  );
  const linkClass = 'flex min-w-0 flex-1 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-white/60';

  return (
    <div className={cn('mb-4 flex items-center gap-2 rounded-xl py-2 pl-3 pr-1.5 text-sm text-white shadow-sm', line.bg)} role="region" aria-label="Coming up">
      <Icon className="size-4 shrink-0 text-white/80" />
      {line.href.startsWith('/')
        ? <Link href={line.href} className={linkClass}>{inner}</Link>
        : <a href={line.href} target="_blank" rel="noopener noreferrer" className={linkClass}>{inner}</a>}
      {lines.length > 1 && (
        <span className="flex shrink-0 items-center text-white/80">
          <button type="button" onClick={() => go(-1)} aria-label="Previous" className="rounded-full p-1 hover:bg-white/15"><ChevronLeft className="size-4" /></button>
          <span className="text-[11px] tabular-nums" aria-label={`${index + 1} of ${lines.length}`}>{index + 1}/{lines.length}</span>
          <button type="button" onClick={() => go(1)} aria-label="Next" className="rounded-full p-1 hover:bg-white/15"><ChevronRight className="size-4" /></button>
        </span>
      )}
      <button type="button" onClick={() => { setHiddenDay(today); try { localStorage.setItem(HIDE_KEY, today); } catch { /* storage blocked */ } }} aria-label="Hide for today" title="Hide for today" className="shrink-0 rounded-full p-1 text-white/70 hover:bg-white/15 hover:text-white"><X className="size-4" /></button>
    </div>
  );
}
