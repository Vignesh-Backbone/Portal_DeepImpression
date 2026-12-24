'use client';

import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Laptop activity for working hours (lib/autoAttendance.ts). While Desk is open on a laptop it says "still here"
 * about once a minute; the server opens a session when the signals start and ends it at the last one when they
 * stop (the laptop slept or Desk was closed). Where the browser allows it (Chrome, Edge, after the person agrees
 * on the Attendance page), it also says when nobody has used the computer for 30 minutes or the screen locked.
 * Phones and tablets send nothing: only laptops and desktops count.
 */
const EVERY_MS = 60_000;
const IDLE_MS = 30 * 60_000;
const LOCK_KEY = 'desk-activity-sent-at';

type IdleDetectorLike = {
  userState: 'active' | 'idle' | null;
  screenState: 'locked' | 'unlocked' | null;
  addEventListener(type: 'change', cb: () => void): void;
  start(opts: { threshold: number; signal: AbortSignal }): Promise<void>;
};
type IdleDetectorCtor = { new (): IdleDetectorLike; requestPermission(): Promise<'granted' | 'denied'> };

export function idleDetectorClass(): IdleDetectorCtor | null {
  return typeof window !== 'undefined' && 'IdleDetector' in window ? (window as unknown as { IdleDetector: IdleDetectorCtor }).IdleDetector : null;
}

export function isLaptop(): boolean {
  if (typeof window === 'undefined') return false;
  const mobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  return !mobile && window.matchMedia('(pointer: fine)').matches;
}

export function ActivityTracker() {
  const queryClient = useQueryClient();
  const awaySince = useRef<string | null>(null);
  const working = useRef<boolean | null>(null);
  const stopped = useRef(false);

  useEffect(() => {
    if (!isLaptop()) return;
    const abort = new AbortController();

    const send = async (force = false) => {
      if (stopped.current) return;
      // Several Desk tabs: one signal a minute is enough
      const last = Number(localStorage.getItem(LOCK_KEY) ?? 0);
      if (!force && Date.now() - last < EVERY_MS * 0.75) return;
      localStorage.setItem(LOCK_KEY, String(Date.now()));
      try {
        const res = await fetch('/api/attendance/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(awaySince.current ? { awaySince: awaySince.current } : {}),
          keepalive: true,
        });
        if (!res.ok) return;
        const out = (await res.json()) as { tracking?: boolean; working?: boolean };
        if (out.tracking === false) { stopped.current = true; return; }
        if (working.current !== null && working.current !== !!out.working) queryClient.invalidateQueries({ queryKey: ['attendance'] });
        working.current = !!out.working;
      } catch { /* offline: the next signal tries again */ }
    };

    // The computer's own "nobody here" and screen lock, only once the person allowed it
    const Detector = idleDetectorClass();
    if (Detector) {
      navigator.permissions?.query({ name: 'idle-detection' as PermissionName }).then((p) => {
        if (p.state !== 'granted' || abort.signal.aborted) return;
        const d = new Detector();
        d.addEventListener('change', () => {
          if (d.screenState === 'locked') awaySince.current ??= new Date().toISOString();
          else if (d.userState === 'idle') awaySince.current ??= new Date(Date.now() - IDLE_MS).toISOString();
          else awaySince.current = null;
          void send(true);
        });
        d.start({ threshold: IDLE_MS, signal: abort.signal }).catch(() => {});
      }).catch(() => {});
    }

    void send(true);
    const id = setInterval(() => void send(), EVERY_MS);
    const wake = () => { if (document.visibilityState === 'visible') void send(true); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    window.addEventListener('online', wake);
    return () => {
      abort.abort();
      clearInterval(id);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
      window.removeEventListener('online', wake);
    };
  }, [queryClient]);

  return null;
}
