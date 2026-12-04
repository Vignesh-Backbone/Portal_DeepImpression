'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { cn, getInitials } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { useTodayAttendance } from '@/hooks/useAttendance';
import { HangingIdCard } from '@/components/layout/HangingIdCard';
import { useFunSetting } from '@/lib/fun/client';

const DROP_KEY = 'di-card-drop';
/** Today's date in India, so the card drops once per working day. */
const istDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

interface IdCardDockProps {
  name:        string;
  role:        string;
  designation: string | null | undefined;
  avatarUrl:   string | null | undefined;
  /** A real Admin (even mid-preview) can open the "View as" picker. */
  canPreview:  boolean;
}

/**
 * The clip in the top bar (replaces the avatar menu). Click it and your full ID card
 * falls from the top of the screen on its lanyard. The first visit of the day drops it
 * automatically; "seen today" is saved only once it is put away.
 */
export function IdCardDock({ name, role, designation, avatarUrl, canPreview }: IdCardDockProps) {
  const [open, setOpen] = useState(false);
  const [anchorX, setAnchorX] = useState<number | null>(null);
  const clipRef = useRef<HTMLButtonElement>(null);
  const { isPreviewing } = useAuth();
  const funOn = useFunSetting();
  const today = useTodayAttendance(false);
  const active = !!today.data?.isActive;

  const show = useCallback(() => {
    const r = clipRef.current?.getBoundingClientRect();
    setAnchorX(r ? r.left + r.width / 2 : null);
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);

  // The once-a-day login drop
  useEffect(() => {
    if (isPreviewing || !funOn) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (localStorage.getItem(DROP_KEY) !== istDay()) timer = setTimeout(show, 700);
    } catch { /* storage blocked: no auto drop */ }
    return () => clearTimeout(timer);
  }, [isPreviewing, funOn, show]);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) { wasOpen.current = true; return; }
    if (!wasOpen.current) return;
    try { localStorage.setItem(DROP_KEY, istDay()); } catch { /* private mode */ }
  }, [open]);

  return (
    <>
      <button
        ref={clipRef}
        onClick={() => (open ? close() : show())}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Your ID card"
        className="group flex items-center gap-2 border-l border-gray-200 pl-3 transition-opacity duration-150 active:scale-[0.98] dark:border-violet-900/30"
      >
        <div className="hidden flex-col items-end md:flex">
          <span className="text-sm font-medium leading-tight text-gray-900 dark:text-white">{name}</span>
          <span className="text-xs capitalize leading-tight text-gray-400 dark:text-violet-300/60">{role.toLowerCase()}</span>
        </div>
        <span className="relative flex origin-top flex-col items-center transition-transform duration-300 group-hover:rotate-[6deg]">
          <span aria-hidden className="-mt-1 h-2.5 w-2.5 rounded-t-[3px] bg-gradient-to-b from-violet-700 to-brand" />
          <span className="flex size-8 items-center justify-center overflow-hidden rounded-lg border border-brand/25 bg-brand-light text-[11px] font-semibold text-brand shadow-sm">
            {avatarUrl ? <img src={avatarUrl} alt="" className="size-full object-cover" /> : getInitials(name)}
          </span>
          <span aria-hidden className={cn('absolute -bottom-0.5 -right-1 size-2.5 rounded-full ring-2 ring-white dark:ring-surface-dark', active ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-600')} />
        </span>
      </button>

      <HangingIdCard
        open={open}
        anchorX={anchorX}
        onClose={close}
        name={name}
        role={role}
        designation={designation}
        avatarUrl={avatarUrl}
        canPreview={canPreview}
      />
    </>
  );
}
