'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { Activity, ChevronLeft, ChevronRight, Clock, MoonStar, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { addDays } from '@/lib/fun/home';
import { fmtMins, hourWindow, isQuiet, level, mayOpenActivity, score, sortPeople, totals, type ActivityDay, type HourCell, type PersonActivity } from '@/lib/activity/heat';
import { UserAvatar } from '@/components/shared/UserAvatar';
import { PageHeader } from '@/components/layout/PageHeader';
import { TeamTimeTabs } from '@/components/attendance/TeamTimeTabs';

const LEVEL = ['', 'bg-emerald-200 dark:bg-emerald-900/60', 'bg-emerald-400 dark:bg-emerald-700', 'bg-emerald-500 dark:bg-emerald-500', 'bg-emerald-700 dark:bg-emerald-300'];
const QUIET = 'bg-amber-200 dark:bg-amber-500/40';
const CLOCKED = 'bg-gray-200 dark:bg-violet-900/40';
const OFF = 'bg-gray-50 dark:bg-surface-dark-2';
const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;

function cellText(c: HourCell, quiet: boolean) {
  const parts = [
    c.clockedMins ? `clocked in ${c.clockedMins}m` : 'not clocked in',
    c.portal ? `${c.portal} portal action${c.portal === 1 ? '' : 's'}` : '',
    c.meetingMins ? `${c.meetingMins}m in meetings` : '',
    c.whatsapp ? `${c.whatsapp} WhatsApp message${c.whatsapp === 1 ? '' : 's'}` : '',
    c.mail ? `${c.mail} email${c.mail === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  return `${hourLabel(c.hour)}: ${parts.join(', ')}${quiet ? '. Quiet: clocked in with no activity seen' : ''}`;
}

function StatCard({ label, value, icon: Icon, accent }: { label: string; value: number | string; icon: React.ElementType; accent: string }) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-gray-200 bg-white px-5 py-4 dark:border-violet-900/40 dark:bg-surface-dark-3">
      <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', accent)}><Icon className="h-5 w-5" /></div>
      <div className="min-w-0">
        <p className="text-2xl font-semibold tabular-nums text-gray-900 dark:text-white">{value}</p>
        <p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">{label}</p>
      </div>
    </div>
  );
}

function Row({ p, from, to, nowHour }: { p: PersonActivity; from: number; to: number; nowHour: number | null }) {
  const t = totals(p, nowHour);
  return (
    <tr className="border-t border-gray-100 dark:border-violet-900/30">
      <th scope="row" className="sticky left-0 z-10 bg-white py-2.5 pl-5 pr-3 text-left font-normal dark:bg-surface-dark-3">
        <div className="flex w-48 items-center gap-3">
          <UserAvatar name={p.name} avatarUrl={p.avatarUrl} size="sm" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-gray-900 dark:text-white">{p.name}</p>
            {p.designation && <p className="truncate text-xs text-gray-500 dark:text-violet-300/55">{p.designation}</p>}
          </div>
        </div>
      </th>
      {p.hours.slice(from, to + 1).map((c) => {
        const quiet = isQuiet(c, nowHour), lv = level(c), text = cellText(c, quiet);
        return (
          <td key={c.hour} className="p-0.5">
            <div title={text} aria-label={text} role="img"
              className={cn('flex h-8 min-w-[2rem] items-center justify-center rounded text-[10px] font-semibold tabular-nums',
                lv ? cn(LEVEL[lv], lv >= 3 ? 'text-white dark:text-emerald-950' : 'text-emerald-950 dark:text-emerald-50') : quiet ? cn(QUIET, 'text-amber-900 dark:text-amber-100') : c.clockedMins ? CLOCKED : OFF,
                c.hour === nowHour && 'ring-1 ring-sky-500')}>
              {lv ? score(c) : quiet ? '·' : ''}
            </div>
          </td>
        );
      })}
      <td className="whitespace-nowrap py-2.5 pl-3 text-right text-xs tabular-nums text-gray-700 dark:text-violet-200">{t.clockedMins ? fmtMins(t.clockedMins) : '—'}</td>
      <td className="whitespace-nowrap py-2.5 pl-3 text-right text-xs tabular-nums text-gray-700 dark:text-violet-200">{t.activeHours}</td>
      <td className={cn('whitespace-nowrap py-2.5 pl-3 text-right text-xs tabular-nums', t.quietHours ? 'font-semibold text-amber-600 dark:text-amber-400' : 'text-gray-400')}>{t.quietHours}</td>
      <td className="whitespace-nowrap py-2.5 pl-3 pr-5 text-right text-xs tabular-nums text-gray-500 dark:text-violet-300/55">{t.portal} · {t.meetingMins ? fmtMins(t.meetingMins) : '0m'} · {t.whatsapp} · {t.mail}</td>
    </tr>
  );
}

export default function TeamActivityPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const allowed = mayOpenActivity((session?.user as any)?.moduleAccess);
  const [date, setDate] = useState<string | null>(null); // null = today, as the server sees it
  const [search, setSearch] = useState('');

  useEffect(() => { if (status !== 'loading' && !allowed) router.replace('/dashboard'); }, [status, allowed, router]);

  const { data, isLoading, isError, isFetching } = useQuery({
    queryKey: ['team', 'activity', date ?? 'today'],
    enabled: allowed,
    queryFn: async (): Promise<ActivityDay> => {
      const r = await fetch(`/api/attendance/team/activity${date ? `?date=${date}` : ''}`);
      if (!r.ok) throw new Error('Could not load the team activity');
      return ((await r.json()) as { data: ActivityDay }).data;
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });

  const shown = data?.date ?? date;
  const isToday = !!data && data.date === data.today;
  const nowHour = data?.nowHour ?? null;
  const view = useMemo(() => {
    if (!data) return null;
    const q = search.trim().toLowerCase();
    const all = sortPeople(data.people, nowHour);
    const seen = all.filter((p) => { const t = totals(p, nowHour); return t.clockedMins > 0 || t.activeHours > 0; });
    const sum = seen.map((p) => totals(p, nowHour));
    return {
      window: hourWindow(data.people),
      rows: seen.filter((p) => !q || p.name.toLowerCase().includes(q)),
      absent: all.filter((p) => !seen.includes(p)),
      clockedIn: sum.filter((t) => t.clockedMins > 0).length,
      quietHours: sum.reduce((n, t) => n + t.quietHours, 0),
      withQuiet: sum.filter((t) => t.longestQuiet >= 2).length,
      calendars: data.people.filter((p) => p.calendarLinked).length,
    };
  }, [data, search, nowHour]);

  if (status === 'loading' || !allowed) return null;
  const step = (days: number) => { if (shown) setDate(addDays(shown, days)); };
  const hours = view ? Array.from({ length: view.window.to - view.window.from + 1 }, (_, i) => view.window.from + i) : [];

  return (
    <div>
      <PageHeader title="Team Activity" description="Hour by hour: what each person's clocked-in time shows in the portal, meetings, WhatsApp and email." actions={<TeamTimeTabs />} />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-1 dark:border-violet-900/40 dark:bg-surface-dark-3">
          <button onClick={() => step(-1)} disabled={!shown} aria-label="Previous day" className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-40 dark:hover:bg-surface-dark-2"><ChevronLeft className="h-4 w-4" /></button>
          <span className="min-w-[9.5rem] px-2 text-center text-sm font-medium text-gray-900 dark:text-white">{shown ? format(parseISO(shown), 'EEE, d MMM yyyy') : '…'}</span>
          <button onClick={() => step(1)} disabled={!shown || isToday} aria-label="Next day" className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-40 dark:hover:bg-surface-dark-2"><ChevronRight className="h-4 w-4" /></button>
        </div>
        {!isToday && data && <button onClick={() => setDate(null)} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-violet-900/40 dark:text-violet-200 dark:hover:bg-surface-dark-3">Today</button>}
        <label className="relative ml-auto">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a name" aria-label="Search a name"
            className="w-56 rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand focus:outline-none dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white" />
        </label>
      </div>

      {view && (
        <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard label="Clocked in this day" value={`${view.clockedIn} of ${data!.people.length}`} icon={Clock} accent="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" />
          <StatCard label="Quiet hours, whole team" value={view.quietHours} icon={MoonStar} accent="bg-amber-500/15 text-amber-600 dark:text-amber-400" />
          <StatCard label="People quiet 2+ hours in a row" value={view.withQuiet} icon={Activity} accent="bg-brand/15 text-brand" />
        </div>
      )}

      {isLoading ? <p className="py-10 text-center text-sm text-gray-500">Loading the team&apos;s activity…</p>
        : isError || !data || !view ? <p className="py-10 text-center text-sm text-red-600 dark:text-red-400">Could not load the team activity. Refresh the page to try again.</p>
        : (
          <>
            {data.feed !== 'ok' && (
              <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                {data.feed === 'off' ? 'WhatsApp and email counts are not connected yet, so this shows portal actions and meetings only.' : 'WhatsApp and email counts could not be read just now, so this shows portal actions and meetings only. More hours may look quiet than really were.'}
              </p>
            )}
            <div className={cn('overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3', isFetching && 'opacity-80')}>
              {view.rows.length === 0
                ? <p className="px-5 py-8 text-center text-sm text-gray-500 dark:text-violet-300/55">{search ? 'Nobody with activity matches that name.' : 'Nobody clocked in or did anything on this day.'}</p>
                : (
                  <table className="w-full border-separate border-spacing-0 text-sm">
                    <thead>
                      <tr className="text-[10px] font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">
                        <th scope="col" className="sticky left-0 z-10 bg-white py-2.5 pl-5 pr-3 text-left dark:bg-surface-dark-3">Person</th>
                        {hours.map((h) => <th key={h} scope="col" className={cn('px-0.5 py-2.5 text-center tabular-nums', h === nowHour && 'text-sky-600 dark:text-sky-400')}>{String(h).padStart(2, '0')}</th>)}
                        <th scope="col" className="py-2.5 pl-3 text-right">Clocked</th>
                        <th scope="col" className="py-2.5 pl-3 text-right">Active hrs</th>
                        <th scope="col" className="py-2.5 pl-3 text-right">Quiet hrs</th>
                        <th scope="col" className="py-2.5 pl-3 pr-5 text-right normal-case" title="Portal actions · time in meetings · WhatsApp messages · emails">Portal · Meet · WA · Mail</th>
                      </tr>
                    </thead>
                    <tbody>{view.rows.map((p) => <Row key={p.userId} p={p} from={view.window.from} to={view.window.to} nowHour={nowHour} />)}</tbody>
                  </table>
                )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-gray-500 dark:text-violet-300/55">
              <span className="flex items-center gap-1.5"><span className={cn('h-3 w-3 rounded', OFF, 'border border-gray-200 dark:border-violet-900/40')} /> Not clocked in</span>
              <span className="flex items-center gap-1.5"><span className={cn('h-3 w-3 rounded', CLOCKED)} /> Clocked in under half the hour</span>
              <span className="flex items-center gap-1.5"><span className={cn('h-3 w-3 rounded', QUIET)} /> Quiet: clocked in, nothing seen</span>
              <span className="flex items-center gap-1.5">Less {[1, 2, 3, 4].map((l) => <span key={l} className={cn('h-3 w-3 rounded', LEVEL[l])} />)} More activity</span>
            </div>

            {view.absent.length > 0 && (
              <div className="mt-5 rounded-xl border border-dashed border-gray-300 px-5 py-4 dark:border-violet-900/50">
                <p className="text-sm font-medium text-gray-900 dark:text-white">Not clocked in and nothing seen ({view.absent.length})</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {view.absent.map((p) => <span key={p.userId} className="rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-700 dark:bg-surface-dark-2 dark:text-violet-200">{p.name}</span>)}
                </div>
              </div>
            )}

            <p className="mt-4 text-xs text-gray-400 dark:text-violet-300/45">
              Times are India time. The number in a box is its activity score: each portal action, WhatsApp message and email counts 1, and a meeting counts 1 for every 15 minutes.
              A quiet hour means the portal saw nothing, not that no work happened: calls, phone work and other apps do not show here.
              Meetings need a linked Google Calendar ({view.calendars} of {data.people.length} linked). WhatsApp counts cover client groups only, for people listed in the WhatsApp team sheet. Emails are those sent from a person&apos;s company address that reach the shared inbox.
            </p>
          </>
        )}
    </div>
  );
}
