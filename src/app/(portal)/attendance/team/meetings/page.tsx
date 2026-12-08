'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { CalendarCheck2, CalendarX2, ChevronLeft, ChevronRight, Lock, Search, Users, Video } from 'lucide-react';
import { cn } from '@/lib/utils';
import { addDays } from '@/lib/fun/home';
import { phaseOf, sortMembers, summarize, type MeetingPhase, type TeamMeeting, type TeamMeetingsDay, type TeamMemberMeetings } from '@/lib/google/teamMeetings';
import { UserAvatar } from '@/components/shared/UserAvatar';
import { PageHeader } from '@/components/layout/PageHeader';
import { TeamTimeTabs } from '@/components/attendance/TeamTimeTabs';
import { useAuth } from '@/hooks/useAuth';

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });

const PHASE: Record<MeetingPhase, { label: string; chip: string }> = {
  now:  { label: 'Now',  chip: 'border-sky-500/50 bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  next: { label: 'Next', chip: 'border-gray-200 bg-white text-gray-800 dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-violet-100' },
  done: { label: 'Done', chip: 'border-gray-200 bg-gray-50 text-gray-400 dark:border-violet-900/30 dark:bg-surface-dark-2 dark:text-violet-300/40' },
};

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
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

function MeetingChip({ m, now }: { m: TeamMeeting; now: number }) {
  const phase = phaseOf(m, now);
  return (
    <div className={cn('flex min-w-0 max-w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs', PHASE[phase].chip)}>
      <span className="shrink-0 font-semibold tabular-nums">{hhmm(m.start)}–{hhmm(m.end)}</span>
      {m.private && <Lock className="h-3 w-3 shrink-0" aria-label="Private" />}
      <span className="truncate" title={m.title}>{m.title}</span>
      {phase === 'now' && <span className="shrink-0 rounded bg-sky-500 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">Now</span>}
      {m.meetLink && phase !== 'done' && (
        <a href={m.meetLink} target="_blank" rel="noreferrer" className="shrink-0 text-brand hover:underline" aria-label={`Open the meeting link for ${m.title}`}>
          <Video className="h-3.5 w-3.5" />
        </a>
      )}
    </div>
  );
}

function MemberRow({ m, now }: { m: TeamMemberMeetings; now: number }) {
  return (
    <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start">
      <div className="flex w-full items-center gap-3 sm:w-56 sm:shrink-0">
        <UserAvatar name={m.name} avatarUrl={m.avatarUrl} size="md" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-gray-900 dark:text-white">{m.name}</p>
          {m.designation && <p className="truncate text-xs text-gray-500 dark:text-violet-300/55">{m.designation}</p>}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-wrap gap-2">
        {m.error ? <p className="text-xs text-amber-600 dark:text-amber-400">{m.error}</p>
          : m.meetings.length === 0 ? <p className="py-1.5 text-xs text-gray-400 dark:text-violet-300/45">No meetings</p>
          : m.meetings.map((x) => <MeetingChip key={x.id} m={x} now={now} />)}
      </div>
    </div>
  );
}

export default function TeamMeetingsPage() {
  const router = useRouter();
  const { isAdmin, isLoading: authLoading } = useAuth();
  const [date, setDate] = useState<string | null>(null); // null = today, as the server sees it
  const [search, setSearch] = useState('');
  const now = useNow(30_000);

  useEffect(() => { if (!authLoading && !isAdmin) router.replace('/dashboard'); }, [isAdmin, authLoading, router]);

  const { data, isLoading, isError, isFetching } = useQuery({
    queryKey: ['team', 'meetings', date ?? 'today'],
    enabled: isAdmin,
    queryFn: async (): Promise<TeamMeetingsDay> => {
      const r = await fetch(`/api/attendance/team/meetings${date ? `?date=${date}` : ''}`);
      if (!r.ok) throw new Error('Could not load the team meetings');
      return ((await r.json()) as { data: TeamMeetingsDay }).data;
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });

  const shown = data?.date ?? date;
  const isToday = !!data && data.date === data.today;
  const stats = useMemo(() => (data ? summarize(data.members, now) : null), [data, now]);
  const { linked, notLinked } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = sortMembers(data?.members ?? [], now).filter((m) => !q || m.name.toLowerCase().includes(q));
    return { linked: all.filter((m) => m.connected), notLinked: all.filter((m) => !m.connected) };
  }, [data, now, search]);

  if (authLoading || !isAdmin) return null;

  const step = (days: number) => { if (shown) setDate(addDays(shown, days)); };

  return (
    <div>
      <PageHeader
        title="Team Meetings"
        description="Who is in which meeting and when, from the Google Calendar each person has linked."
        actions={<TeamTimeTabs />}
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-1 dark:border-violet-900/40 dark:bg-surface-dark-3">
          <button onClick={() => step(-1)} disabled={!shown} aria-label="Previous day" className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-40 dark:hover:bg-surface-dark-2"><ChevronLeft className="h-4 w-4" /></button>
          <span className="min-w-[9.5rem] px-2 text-center text-sm font-medium text-gray-900 dark:text-white">{shown ? format(parseISO(shown), 'EEE, d MMM yyyy') : '…'}</span>
          <button onClick={() => step(1)} disabled={!shown} aria-label="Next day" className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-40 dark:hover:bg-surface-dark-2"><ChevronRight className="h-4 w-4" /></button>
        </div>
        {!isToday && data && <button onClick={() => setDate(null)} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-violet-900/40 dark:text-violet-200 dark:hover:bg-surface-dark-3">Today</button>}
        <label className="relative ml-auto">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a name" aria-label="Search a name"
            className="w-56 rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand focus:outline-none dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white" />
        </label>
      </div>

      {stats && (
        <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard label="Calendars linked" value={`${stats.linked} of ${stats.people}`} icon={CalendarCheck2} accent="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" />
          <StatCard label={isToday ? 'In a meeting now' : 'In a meeting now (today only)'} value={isToday ? stats.inMeetingNow : '—'} icon={Video} accent="bg-sky-500/15 text-sky-600 dark:text-sky-400" />
          <StatCard label="Meetings this day" value={stats.meetings} icon={Users} accent="bg-brand/15 text-brand" />
        </div>
      )}

      {isLoading ? <p className="py-10 text-center text-sm text-gray-500">Loading the team&apos;s calendars…</p>
        : isError || !data ? <p className="py-10 text-center text-sm text-red-600 dark:text-red-400">Could not load the team meetings. Refresh the page to try again.</p>
        : (
          <>
            <div className={cn('divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white dark:divide-violet-900/30 dark:border-violet-900/40 dark:bg-surface-dark-3', isFetching && 'opacity-80')}>
              {linked.length === 0
                ? <p className="px-5 py-8 text-center text-sm text-gray-500 dark:text-violet-300/55">{search ? 'No linked calendar matches that name.' : 'Nobody has linked a Google Calendar yet. Each person links their own under Settings → Calendar.'}</p>
                : linked.map((m) => <MemberRow key={m.userId} m={m} now={isToday ? now : 0} />)}
            </div>

            {notLinked.length > 0 && (
              <div className="mt-5 rounded-xl border border-dashed border-gray-300 px-5 py-4 dark:border-violet-900/50">
                <p className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-white"><CalendarX2 className="h-4 w-4 text-amber-500" /> Not linked yet ({notLinked.length})</p>
                <p className="mt-1 text-xs text-gray-500 dark:text-violet-300/55">
                  Their meetings do not show here. Each person links their own calendar with their company Google account under <Link href="/settings?tab=calendar" className="text-brand hover:underline">Settings → Calendar</Link>.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {notLinked.map((m) => <span key={m.userId} className="rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-700 dark:bg-surface-dark-2 dark:text-violet-200">{m.name}</span>)}
                </div>
              </div>
            )}

            <p className="mt-4 text-xs text-gray-400 dark:text-violet-300/45">Times are India time. All-day events and declined invitations are left out. An event marked Private in Google Calendar shows only as “Busy”.</p>
          </>
        )}
    </div>
  );
}
