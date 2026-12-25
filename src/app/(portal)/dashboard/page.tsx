'use client';

import { useEffect } from 'react';
import { motion, type Easing } from 'framer-motion';
import { CalendarOff, CheckSquare, FlaskConical, Users, AlertTriangle, CalendarClock, CheckCheck } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useUIStore } from '@/store/useUIStore';
import { useTaskPanelStore } from '@/store/useTaskPanelStore';
import {
  useDashboardStats,
  useDashboardOverview,
  useTeamPresence,
  useUpcomingLeaves,
} from '@/hooks/useDashboard';
import { useHeadsUp } from '@/hooks/useTimeline';
import { HeadsUpBoard } from '@/components/attendance/HeadsUpBoard';
import { KpiCard } from '@/components/ui/KpiCard';
import { DashboardHero } from '@/components/dashboard/DashboardHero';
import { TaskPipelineCard } from '@/components/dashboard/TaskPipelineCard';
import { FocusPanels } from '@/components/dashboard/FocusPanels';
import { UpcomingHolidays } from '@/components/dashboard/UpcomingHolidays';
import { Celebrations } from '@/components/dashboard/Celebrations';
import { DetailsNudge } from '@/components/dashboard/DetailsNudge';
import { WeeklyUploads } from '@/components/finance/WeeklyUploads';
import { BirthdaySpotlight } from '@/components/dashboard/fun/BirthdaySpotlight';
import { PixelCard, StreakCard, ThisOrThatCard, BirthdayCountdownCard } from '@/components/dashboard/fun/FunTiles';
import { useFunHome } from '@/hooks/useFunHome';
import { WrappedReadyBanner } from '@/components/fun/Wrapped';
import { DeparturesBoard } from '@/components/fun/Flights';
import { FestiveBanner } from '@/components/fun/FestiveBanner';
import { WeeklyAttendanceBar } from '@/components/dashboard/WeeklyAttendanceBar';
import { TeamPresenceList, TeamPresenceListSkeleton } from '@/components/dashboard/TeamPresenceList';
import { UpcomingLeaves, UpcomingLeavesSkeleton } from '@/components/dashboard/UpcomingLeaves';
import { QuoteDisplay } from '@/components/dashboard/QuoteDisplay';
import { ConnectLLMCard } from '@/components/dashboard/ConnectLLMCard';
import { ClockInStrip } from '@/components/dashboard/ClockInStrip';
import { TopPerformers } from '@/components/dashboard/TopPerformers';

const fadeIn = {
  hidden:  { opacity: 0, y: 8 },
  visible: (i: number) => ({
    opacity: 1, y: 0,
    transition: { duration: 0.15, delay: i * 0.05, ease: 'easeOut' as Easing },
  }),
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function DashboardPage() {
  const { user, isAdmin } = useAuth();
  const { setPageTitle } = useUIStore();

  const statsQuery    = useDashboardStats();
  const overviewQuery = useDashboardOverview();
  const presenceQuery = useTeamPresence();
  const leavesQuery   = useUpcomingLeaves();
  const headsUpQuery  = useHeadsUp(7);
  const funQuery      = useFunHome();
  const fun           = funQuery.data;

  useEffect(() => { setPageTitle('Dashboard'); }, [setPageTitle]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const firstName = (user as any)?.name?.split(' ')[0] ?? 'there';
  const stats = statsQuery.data;
  const ov = overviewQuery.data;
  const openList = useTaskPanelStore((st) => st.openList);
  const presence = presenceQuery.data ?? [];

  const closedTotal = (ov?.closedByDay ?? []).reduce((s, d) => s + d.count, 0);
  const inReview = (ov?.taskStatus.INTERNAL_REVIEW ?? 0) + (ov?.taskStatus.CLIENT_REVIEW ?? 0);

  const summary = isAdmin
    ? <>
        <strong className="font-semibold text-zinc-950 dark:text-white">{stats?.presentToday ?? '–'}</strong> of {stats?.totalEmployees ?? '–'} teammates are in today.
        {' '}You have <strong className="font-semibold text-zinc-950 dark:text-white">{plural(ov?.myOpen ?? 0, 'open task')}</strong>; the team has {stats?.openTasks ?? '–'} in all
        {inReview > 0 && <>, <strong className="font-semibold text-zinc-950 dark:text-white">{inReview}</strong> waiting in review</>}
        {(stats?.pendingApprovals ?? 0) > 0 && <>, and <strong className="font-semibold text-brand">{plural(stats!.pendingApprovals!, 'approval')}</strong> need you</>}.
      </>
    : <>
        You have <strong className="font-semibold text-zinc-950 dark:text-white">{plural(ov?.myOpen ?? 0, 'open task')}</strong>
        {(ov?.dueThisWeek ?? 0) > 0 && <>, <strong className="font-semibold text-zinc-950 dark:text-white">{ov!.dueThisWeek}</strong> due this week</>}
        {(ov?.overdue ?? 0) > 0 && <>, and <strong className="font-semibold text-rose-600 dark:text-rose-400">{ov!.overdue} overdue</strong></>}.
      </>;

  const heroStats = isAdmin
    ? [
        { label: 'Present', value: stats?.presentToday ?? '–', href: '/attendance/team' },
        { label: 'My open tasks', value: ov?.myOpen ?? '–', onClick: () => openList() },
        { label: 'Approvals', value: stats?.pendingApprovals ?? '–', accent: (stats?.pendingApprovals ?? 0) > 0, href: '/approvals' },
      ]
    : [
        { label: 'Open', value: ov?.myOpen ?? '–', onClick: () => openList() },
        { label: 'Due this week', value: ov?.dueThisWeek ?? '–', onClick: () => openList('this_week') },
        { label: 'Overdue', value: ov?.overdue ?? '–', accent: (ov?.overdue ?? 0) > 0, onClick: () => openList('overdue') },
      ];

  return (
    <motion.div initial="hidden" animate="visible" className="mx-auto flex max-w-screen-xl flex-col gap-4 pb-10">
      {/* The spotlight: pinned first on Home. Whatever the team should be looking forward to goes here:
          today the year-end block (Christmas, countdown to the new year, resolutions, ideas for Backbone);
          next, event calendars and countdowns such as plan submission. Empty outside those times. */}
      <motion.div custom={0} variants={fadeIn} className="empty:hidden"><FestiveBanner firstName={firstName} /></motion.div>

      {/* Swipe-to-clock-in, only until you've clocked in today */}
      <motion.div custom={0} variants={fadeIn} className="empty:hidden"><ClockInStrip /></motion.div>

      {/* On someone's birthday, their photo leads the page */}
      {/* Top performers first: the first thing everyone sees when they open Desk */}
      <motion.div custom={0} variants={fadeIn}><TopPerformers /></motion.div>

      <motion.div custom={0} variants={fadeIn} className="empty:hidden"><BirthdaySpotlight people={fun?.birthdays.today} /></motion.div>

      <motion.div custom={0} variants={fadeIn}>
        <DashboardHero firstName={firstName} summary={summary} stats={heroStats} present={presence}>
          <QuoteDisplay />
        </DashboardHero>
      </motion.div>

      <motion.div custom={0} variants={fadeIn} className="flex flex-col gap-4 empty:hidden"><WeeklyUploads /><WrappedReadyBanner firstName={firstName} /><DetailsNudge /></motion.div>

      {/* What needs this person now: their decisions, and their pending tasks (then the team's) */}
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      <motion.div custom={1} variants={fadeIn}><FocusPanels userId={(user as any)?.id ?? ''} /></motion.div>

      {/* KPI tiles */}
      <motion.div custom={1} variants={fadeIn} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isAdmin ? (
          <>
            <KpiCard href="/attendance/team" title="Present today" tone="emerald" icon={Users} value={stats?.presentToday ?? '–'} caption={`of ${stats?.totalEmployees ?? 0} employees`} trend={ov?.presenceByDay.map((d) => d.count)} />
            <KpiCard href="/tasks?mine=1" onClick={() => openList()} title="My open tasks" tone="violet" icon={CheckSquare} value={ov?.myOpen ?? '–'} caption={`${stats?.openTasks ?? '–'} open across the team`} />
            <KpiCard href="/tasks/team?col=INTERNAL_REVIEW" title="In review" tone="amber" icon={FlaskConical} value={stats ? inReview || stats.readyForQACount : '–'} caption={inReview > 0 ? 'internal + client review' : 'nothing waiting'} />
            <KpiCard href="/approvals" title="On leave today" tone="rose" icon={CalendarOff} value={stats?.onLeave ?? '–'} caption={`${stats?.pendingApprovals ?? 0} request${stats?.pendingApprovals === 1 ? '' : 's'} awaiting approval`} />
          </>
        ) : (
          <>
            <KpiCard href="/tasks?mine=1" onClick={() => openList()} title="My open tasks" tone="violet" icon={CheckSquare} value={ov?.myOpen ?? '–'} caption="assigned to you or shared with you" />
            <KpiCard href="/tasks?mine=1&due=this_week" onClick={() => openList('this_week')} title="Due this week" tone="amber" icon={CalendarClock} value={ov?.dueThisWeek ?? '–'} caption="next 7 days" />
            <KpiCard href="/tasks?mine=1&due=overdue" onClick={() => openList('overdue')} title="Overdue" tone="rose" icon={AlertTriangle} value={ov?.overdue ?? '–'} caption={(ov?.overdue ?? 0) > 0 ? 'needs attention' : 'all on track'} />
            <KpiCard href="/tasks?mine=1&col=CLOSED" title="Finished" tone="emerald" icon={CheckCheck} value={closedTotal} caption="in the last 14 days" trend={ov?.closedByDay.map((d) => d.count)} />
          </>
        )}
      </motion.div>

      {/* Team pulse: Pixel, your streak, this or that */}
      <motion.div custom={2} variants={fadeIn} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <PixelCard data={fun?.pixel} />
        <StreakCard data={fun?.streak} />
        <div className="md:col-span-2 xl:col-span-1"><ThisOrThatCard data={fun?.thisOrThat} /></div>
      </motion.div>

      {/* Pipeline + presence */}
      <div className="grid gap-4 lg:grid-cols-3">
        <motion.div custom={2} variants={fadeIn} className="lg:col-span-2">
          <TaskPipelineCard data={ov} />
        </motion.div>
        <motion.div custom={3} variants={fadeIn}>
          {presenceQuery.isLoading ? <TeamPresenceListSkeleton /> : <TeamPresenceList entries={presence} href={isAdmin ? '/attendance/team' : '/attendance'} />}
        </motion.div>
      </div>

      {/* Work + what's coming up */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <motion.div custom={6} variants={fadeIn}>
            <WeeklyAttendanceBar />
          </motion.div>
        </div>

        <div className="flex flex-col gap-4">
          <motion.div custom={4} variants={fadeIn}>
            <DeparturesBoard />
          </motion.div>
          {fun?.birthdays.next && (
            <motion.div custom={4} variants={fadeIn}>
              <BirthdayCountdownCard next={fun.birthdays.next} />
            </motion.div>
          )}
          {isAdmin && (
            <motion.div custom={4} variants={fadeIn}>
              <HeadsUpBoard
                items={headsUpQuery.data?.items ?? []}
                todayKey={headsUpQuery.data?.today ?? ''}
                href="/attendance/team/timeline"
                title="Heads-up · next 7 days"
                emptyText="Nobody's away or leaving early this week."
              />
            </motion.div>
          )}
          <motion.div custom={5} variants={fadeIn}>
            {leavesQuery.isLoading ? <UpcomingLeavesSkeleton /> : <UpcomingLeaves leaves={leavesQuery.data ?? []} />}
          </motion.div>
          <motion.div custom={6} variants={fadeIn}>
            <UpcomingHolidays />
          </motion.div>
          <motion.div custom={6} variants={fadeIn}>
            <Celebrations />
          </motion.div>
          <motion.div custom={7} variants={fadeIn}>
            <ConnectLLMCard />
          </motion.div>
        </div>
      </div>
    </motion.div>
  );
}

