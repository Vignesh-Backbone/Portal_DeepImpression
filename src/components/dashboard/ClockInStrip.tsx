'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import { useAuth } from '@/hooks/useAuth';
import { useClockIn, useTodayAttendance } from '@/hooks/useAttendance';
import { SwipeToClockIn } from '@/components/shared/SwipeToClockIn';

/**
 * Home's "start your day" strip: shows only until you clock in for the first time today
 * (and only for people who are expected to clock in). After the swipe it says so, then goes away.
 */
export function ClockInStrip() {
  const { user, isPreviewing } = useAuth();
  const today = useTodayAttendance(false);
  const clockIn = useClockIn();
  const [now, setNow] = useState<Date | null>(null);
  const [justDone, setJustDone] = useState(false);

  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!justDone) return;
    const t = setTimeout(() => setJustDone(false), 2600);
    return () => clearTimeout(t);
  }, [justDone]);

  const t = today.data;
  const needed = !!t && t.attendanceMode !== 'ANYWHERE' && t.sessions.length === 0 && !isPreviewing;
  const show = needed || justDone;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const u = user as any;
  const name: string = u?.name ?? 'You';

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.section
          key="clockin"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.25 }}
          className="overflow-hidden"
        >
          <div className="relative overflow-hidden rounded-2xl border border-black/10 bg-white dark:border-white/10 dark:bg-surface-dark-3">
            <div aria-hidden className="pointer-events-none absolute inset-0 text-zinc-900 opacity-[0.06] [background-image:repeating-radial-gradient(circle_at_0%_100%,transparent_0_26px,currentColor_26px_27px)] dark:text-white" />
            <div aria-hidden className="pointer-events-none absolute -left-16 -top-20 size-56 rounded-full bg-emerald-400/20 blur-3xl" />
            <div className="relative flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="shrink-0 sm:w-48">
                <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">{now ? format(now, 'EEEE, d MMM') : ' '}</p>
                <p className="text-3xl font-semibold tabular-nums tracking-tight text-zinc-950 dark:text-white">{now ? format(now, 'HH:mm') : '--:--'}</p>
                <p className="text-xs text-zinc-500">{justDone ? 'Have a great day!' : "You haven't clocked in yet"}</p>
              </div>
              <SwipeToClockIn
                size="lg"
                className="flex-1"
                name={name}
                avatarUrl={u?.avatarUrl ?? null}
                done={justDone}
                doneLabel={`Clocked in at ${now ? format(new Date(), 'HH:mm') : ''}`}
                label="Swipe your ID to clock in"
                onComplete={async () => { await clockIn.mutateAsync('OFFICE'); setJustDone(true); }}
              />
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
