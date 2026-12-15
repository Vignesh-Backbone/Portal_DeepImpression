'use client';

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CalendarCheck2, CalendarPlus, Loader2, Plane, Unplug } from 'lucide-react';
import { useCalendarToday } from '@/components/fun/Flights';

/** Settings → Calendar: connect your own Google Calendar, for meeting "flights" and creating Google Meet meetings. */
export function CalendarCard() {
  const { data, isLoading } = useCalendarToday();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('calendar') === 'connected') setNotice({ ok: true, text: 'Google Calendar connected. Your next meeting will show as a flight in the top bar.' });
    const err = sp.get('calendarError');
    if (err) setNotice({ ok: false, text: err });
  }, []);

  const disconnect = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/me/calendar/disconnect', { method: 'POST' });
      if (!r.ok) throw new Error();
      await qc.invalidateQueries({ queryKey: ['me', 'calendar'] });
      toast.success('Google Calendar disconnected');
      setNotice(null);
    } catch { toast.error('Could not disconnect. Try again.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Google Calendar</h2>
        <p className="mt-1 max-w-xl text-xs text-gray-500 dark:text-violet-300/55">
          Your meetings become flights: a boarding chip in the top bar an hour before, “Boarding” with a plane fly-by 10 minutes before,
          “Last call” at 2 minutes, and a <b>Board now</b> button that opens the Meet link. Today&apos;s meetings also show on Home as a departures board.
          Desk also adds the meetings you create with <b>New meeting</b> on the Meetings page. It never changes or deletes your other events.
        </p>
        <p className="mt-2 max-w-xl text-xs text-gray-500 dark:text-violet-300/55">
          Once connected, admins can see the <b>time and title</b> of your meetings on the Team Time page, so everyone knows who is in which meeting.
          An event you mark <b>Private</b> in Google Calendar shows only as “Busy”.
        </p>
      </div>

      {notice && (
        <p className={notice.ok ? 'rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300'}>{notice.text}</p>
      )}

      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-gray-200 p-4 dark:border-violet-900/40">
        <span className="flex size-10 items-center justify-center rounded-lg border border-black/10 p-0.5 dark:border-white/10">
          <span className="flex size-full items-center justify-center rounded-md bg-gradient-to-br from-sky-500 to-indigo-600 text-white"><Plane className="size-4 rotate-45" /></span>
        </span>
        <div className="min-w-0 flex-1">
          {isLoading ? <p className="text-sm text-gray-500">Checking…</p>
            : data?.connected ? <><p className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-white"><CalendarCheck2 className="size-4 text-emerald-500" /> Connected</p><p className="truncate text-xs text-gray-500">{data.email ?? 'Your Google account'} · {data.meetings.length} meeting{data.meetings.length === 1 ? '' : 's'} today</p></>
            : <><p className="text-sm font-medium text-gray-900 dark:text-white">Not connected</p><p className="text-xs text-gray-500">{data?.ready === false ? 'An admin needs to finish the Google sign-in setup first.' : 'Sign in with the Google account that holds your work calendar.'}</p></>}
        </div>
        {data?.connected && !data.canCreate && <a href="/api/me/calendar/connect" className="rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand-hover">Connect again to create meetings</a>}
        {data?.connected ? (
          <button onClick={disconnect} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-violet-900/40 dark:text-violet-200 dark:hover:bg-surface-dark-3">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Unplug className="size-4" />} Disconnect
          </button>
        ) : data?.ready !== false && (
          <a href="/api/me/calendar/connect" className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand-hover">
            <CalendarPlus className="size-4" /> Connect Google Calendar
          </a>
        )}
      </div>
      {data?.error && <p className="text-xs text-amber-600 dark:text-amber-400">{data.error}</p>}
    </div>
  );
}
