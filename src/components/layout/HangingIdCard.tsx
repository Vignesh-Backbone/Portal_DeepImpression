'use client';

import { useEffect, useRef, useState, type ElementType } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { signOut } from 'next-auth/react';
import { CalendarDays, Eye, LogIn, LogOut, Settings, Umbrella, User, X } from 'lucide-react';
import { cn, getInitials } from '@/lib/utils';
import { formatWorkedTime } from '@/lib/attendance';
import { useAuth, forgetSignedInUser } from '@/hooks/useAuth';
import { useClockIn, useClockOut, useTodayAttendance } from '@/hooks/useAttendance';
import { useUIStore } from '@/store/useUIStore';
import { useViewAsStore } from '@/store/useViewAsStore';

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true });

const LINKS: { href: string; label: string; icon: ElementType }[] = [
  { href: '/profile',           label: 'My profile', icon: User },
  { href: '/attendance',        label: 'My time',    icon: CalendarDays },
  { href: '/attendance/leaves', label: 'Time off',   icon: Umbrella },
  { href: '/settings',          label: 'Settings',   icon: Settings },
];

interface HangingIdCardProps {
  open:        boolean;
  onClose:     () => void;
  name:        string;
  role:        string;
  designation: string | null | undefined;
  avatarUrl:   string | null | undefined;
  canPreview:  boolean;
}

/**
 * Your ID card: a plain, still card in the middle of the screen. One side only,
 * with today's clock-in button as the main thing on it, then shortcuts and sign out.
 */
export function HangingIdCard(props: HangingIdCardProps) {
  const { open } = props;
  const [visible, setVisible] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) { setVisible(true); setClosing(false); return; }
    if (!visible) return;
    setClosing(true);
    const t = setTimeout(() => { setVisible(false); setClosing(false); }, 150);
    return () => clearTimeout(t);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!visible || typeof document === 'undefined') return null;
  return createPortal(<Card {...props} closing={closing} />, document.body);
}

function Card({ onClose, name, role, designation, avatarUrl, canPreview, closing }: HangingIdCardProps & { closing: boolean }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const { isPreviewing } = useAuth();
  const { companyName, companyLogoUrl } = useUIStore();
  const setPickerOpen = useViewAsStore((s) => s.setPickerOpen);
  const today = useTodayAttendance(false);
  const clockIn = useClockIn();
  const clockOut = useClockOut();

  const t = today.data;
  const active = !!t?.isActive;
  const mustClockIn = t?.attendanceMode !== 'ANYWHERE';
  const cameBack = (t?.sessions.length ?? 0) > 0;
  const workedMins = (t?.totalWorkedMins ?? 0) + (active && t?.activeSession ? Math.max(0, Math.round((Date.now() - new Date(t.activeSession.clockIn).getTime()) / 60000)) : 0);
  const brand = (companyName || 'Backbone').toUpperCase();

  // Esc puts it away; focus the card when it opens
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    cardRef.current?.focus({ preventScroll: true });
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className={cn('fixed inset-0 z-[70] flex items-center justify-center p-4 transition-opacity duration-150', closing && 'pointer-events-none opacity-0')} aria-modal="true" role="dialog" aria-label="Your ID card">
      {/* Backdrop: click to close */}
      <div className="absolute inset-0 bg-zinc-950/40 dark:bg-black/60" onClick={onClose} />

      <div
        ref={cardRef}
        tabIndex={-1}
        className="relative flex max-h-full w-full max-w-[340px] flex-col overflow-y-auto rounded-2xl bg-white text-zinc-900 shadow-2xl outline-none ring-1 ring-black/10 dark:bg-surface-dark-2 dark:text-white dark:ring-white/10"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 bg-brand px-4 py-3 text-white">
          <span className="flex min-w-0 items-center gap-2">
            {companyLogoUrl
              ? <img src={companyLogoUrl} alt="" className="size-6 shrink-0 rounded-md bg-white/90 object-contain p-0.5" />
              : <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-white/20 text-[11px] font-bold">{brand.charAt(0)}</span>}
            <span className="truncate text-[11px] font-bold tracking-[0.18em]">{brand}</span>
          </span>
          <button onClick={onClose} aria-label="Close" className="flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-white/20"><X className="size-4" /></button>
        </div>

        {/* Who you are */}
        <div className="flex items-center gap-3 px-4 pt-4">
          <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-light text-lg font-semibold text-brand">
            {avatarUrl ? <img src={avatarUrl} alt="" draggable={false} className="size-full object-cover" /> : getInitials(name)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-base font-semibold leading-tight">{name}</p>
            <p className="truncate text-sm text-zinc-500 dark:text-zinc-400">{designation || <span className="capitalize">{role.toLowerCase()}</span>}</p>
          </div>
        </div>

        {/* Today's attendance: the main thing on the card */}
        <section className="px-4 pt-4">
          {isPreviewing ? (
            <p className="rounded-xl bg-zinc-50 p-3 text-sm text-zinc-500 dark:bg-white/5 dark:text-zinc-400">You're previewing someone else, so clocking in is turned off.</p>
          ) : today.isLoading ? (
            <div className="h-[92px] rounded-xl bg-zinc-100 dark:bg-white/5" />
          ) : active ? (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-50 p-3 dark:bg-emerald-500/10">
              <p className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                <span className="size-2 rounded-full bg-emerald-500" />
                Clocked in since {t?.activeSession ? time(t.activeSession.clockIn) : '–'}
              </p>
              <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-300">{formatWorkedTime(workedMins)} worked today</p>
              <button onClick={() => clockOut.mutate()} disabled={clockOut.isPending} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-black/10 bg-white text-sm font-semibold hover:bg-zinc-50 disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10">
                <LogOut className="size-4" /> {clockOut.isPending ? 'Clocking out…' : 'Clock out'}
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-black/10 bg-zinc-50 p-3 dark:border-white/10 dark:bg-white/5">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <span className="size-2 rounded-full bg-zinc-400" />
                Not clocked in
              </p>
              <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
                {cameBack ? `${formatWorkedTime(workedMins)} worked today` : mustClockIn ? 'Mark your attendance for today.' : 'Clocking in is optional for you.'}
              </p>
              <button onClick={() => clockIn.mutate('OFFICE')} disabled={clockIn.isPending} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand text-base font-semibold text-white hover:opacity-90 disabled:opacity-60">
                <LogIn className="size-4" /> {clockIn.isPending ? 'Clocking in…' : cameBack ? 'Clock back in' : 'Clock in'}
              </button>
            </div>
          )}
        </section>

        {/* Shortcuts */}
        <section className="grid grid-cols-4 gap-1.5 px-4 py-4">
          {LINKS.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} onClick={onClose} className="flex flex-col items-center gap-1.5 rounded-xl px-1 py-2 text-center text-[11px] font-medium leading-tight text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/5">
              <Icon className="size-4 text-brand" />
              {label}
            </Link>
          ))}
        </section>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-black/5 px-3 py-2 dark:border-white/10">
          {canPreview ? (
            <button onClick={() => { onClose(); setPickerOpen(true); }} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/5"><Eye className="size-3.5" /> View as…</button>
          ) : <span />}
          <button onClick={() => { onClose(); forgetSignedInUser(); signOut({ callbackUrl: '/login', redirect: true }); }} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-status-absent hover:bg-red-50 dark:hover:bg-red-950/40"><LogOut className="size-3.5" /> Sign out</button>
        </div>
      </div>
    </div>
  );
}
