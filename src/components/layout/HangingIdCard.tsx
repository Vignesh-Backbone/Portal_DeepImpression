'use client';

import { useEffect, useRef, useState, type ElementType, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { signOut } from 'next-auth/react';
import { CalendarDays, Eye, LogOut, RotateCcw, Settings, Umbrella, User, X } from 'lucide-react';
import { cn, getInitials } from '@/lib/utils';
import { formatWorkedTime } from '@/lib/attendance';
import { useAuth, forgetSignedInUser } from '@/hooks/useAuth';
import { useClockIn, useClockOut, useTodayAttendance } from '@/hooks/useAttendance';
import { useUIStore } from '@/store/useUIStore';
import { useViewAsStore } from '@/store/useViewAsStore';
import type { MyProfile } from '@/types/profile';
import { SwipeToClockIn } from '@/components/shared/SwipeToClockIn';
import { useBadges } from '@/hooks/useBadges';
import { BADGES, TIER_NAMES, topEarned } from '@/lib/fun/badges';
import { TIER_RING } from '@/components/fun/BadgesCard';

const N = 10;                 // rope points
const BASE_W = 272, BASE_H = 424;
const STRAP_TEXT = Array(14).fill('DEEP IMPRESSION').join('  •  ');

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true });
const longDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const LINKS: { href: string; label: string; icon: ElementType; tone: string }[] = [
  { href: '/profile',           label: 'My profile', icon: User,         tone: 'from-violet-500 to-purple-600' },
  { href: '/attendance',        label: 'My time',    icon: CalendarDays, tone: 'from-cyan-500 to-blue-600' },
  { href: '/attendance/leaves', label: 'Time off',   icon: Umbrella,     tone: 'from-emerald-500 to-teal-600' },
  { href: '/settings',          label: 'Settings',   icon: Settings,     tone: 'from-amber-500 to-orange-600' },
];

interface Pt { x: number; y: number; px: number; py: number }

interface HangingIdCardProps {
  open:        boolean;
  /** Where the strap comes down from (the clip in the top bar), in viewport pixels. */
  anchorX:     number | null;
  onClose:     () => void;
  name:        string;
  role:        string;
  designation: string | null | undefined;
  avatarUrl:   string | null | undefined;
  canPreview:  boolean;
}

/**
 * The full ID card: it falls from the top of the screen on a Backbone lanyard,
 * swings with real rope physics, can be grabbed and thrown, and flips over (tap it)
 * to show today's clock-in, your details and shortcuts.
 */
export function HangingIdCard(props: HangingIdCardProps) {
  const { open } = props;
  const [visible, setVisible] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) { setVisible(true); setClosing(false); return; }
    if (!visible) return;
    setClosing(true);
    const t = setTimeout(() => { setVisible(false); setClosing(false); }, 520);
    return () => clearTimeout(t);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!visible || typeof document === 'undefined') return null;
  return createPortal(<CardStage {...props} closing={closing} />, document.body);
}

function CardStage({ anchorX, onClose, name, role, designation, avatarUrl, canPreview, closing }: HangingIdCardProps & { closing: boolean }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const strapRef = useRef<SVGPathElement>(null);
  const edgeRef = useRef<SVGPathElement>(null);
  const stitchRef = useRef<SVGPathElement>(null);
  const [flipped, setFlipped] = useState(false);
  const [dims, setDims] = useState({ w: BASE_W, h: BASE_H });

  const { isPreviewing } = useAuth();
  const { companyName, companyLogoUrl } = useUIStore();
  const setPickerOpen = useViewAsStore((s) => s.setPickerOpen);
  const today = useTodayAttendance(false);
  const clockIn = useClockIn();
  const clockOut = useClockOut();
  // Same cache as the profile page; only fetched while the card is out
  const profile = useQuery({
    queryKey: ['myProfile'],
    queryFn: async (): Promise<MyProfile> => {
      const res = await fetch('/api/employees/me');
      if (!res.ok) throw new Error('Failed to fetch profile');
      return ((await res.json()) as { data: MyProfile }).data;
    },
    staleTime: 5 * 60_000,
    enabled: !isPreviewing,
  });
  const p = isPreviewing ? undefined : profile.data;
  const badgeQuery = useBadges(null, !isPreviewing);
  const charms = topEarned(badgeQuery.data?.badges ?? []);

  const t = today.data;
  const active = !!t?.isActive;
  const mustClockIn = t?.attendanceMode !== 'ANYWHERE';
  const workedMins = (t?.totalWorkedMins ?? 0) + (active && t?.activeSession ? Math.max(0, Math.round((Date.now() - new Date(t.activeSession.clockIn).getTime()) / 60000)) : 0);
  const initials = getInitials(name);
  const brand = (companyName || 'Backbone').toUpperCase();

  // ── Physics (kept in refs; React only re-renders for content changes) ─────────
  const sim = useRef({
    pts: [] as Pt[], seg: 22, ax: 0, ay: -14, w: BASE_W, h: BASE_H,
    ang: 0, av: 0, flip: 0, flipT: 0, lastX: 0,
    drag: null as null | { x: number; y: number; ox: number; oy: number; sx: number; sy: number; t: number; moved: boolean },
    raf: 0, calm: 0, reduce: false,
  });

  useEffect(() => {
    const s = sim.current;
    s.reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const layout = (drop: boolean) => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const scale = Math.max(0.68, Math.min(1, (vh - 120) / BASE_H, (vw - 24) / BASE_W));
      s.w = Math.round(BASE_W * scale); s.h = Math.round(BASE_H * scale);
      setDims({ w: s.w, h: s.h });
      s.seg = Math.max(7, Math.min(22, (vh - s.h - 28) / N));
      // Hang it in the middle of the screen, well clear of the edges (the top-bar clip only starts the drop)
      void anchorX;
      s.ax = Math.round(vw / 2);
      if (drop || !s.pts.length) {
        s.pts = [];
        for (let i = 0; i <= N; i++) {
          // Start straight up above the anchor, a little to one side: it falls and swings down
          const x = s.reduce ? s.ax : s.ax - i * s.seg * 0.38;
          const y = s.reduce ? s.ay + i * s.seg : s.ay - i * s.seg * 0.92;
          s.pts.push({ x, y, px: x, py: y });
        }
        s.ang = 0; s.av = 0;
      }
      if (s.reduce) for (let k = 0; k < 400; k++) step();
    };

    const step = () => {
      const { pts, seg } = s;
      const vw = window.innerWidth, vh = window.innerHeight;
      for (let i = 1; i <= N; i++) {
        const q = pts[i], vx = (q.x - q.px) * 0.986, vy = (q.y - q.py) * 0.986;
        q.px = q.x; q.py = q.y; q.x += vx; q.y += vy + 0.62;
      }
      const L = pts[N];
      if (s.drag) { L.x += (s.drag.x - L.x) * 0.45; L.y += (s.drag.y - L.y) * 0.45; }
      for (let k = 0; k < 16; k++) {
        for (let i = 0; i < N; i++) {
          const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - seg) / d;
          if (i === 0) { b.x -= dx * f; b.y -= dy * f; }
          else if (s.drag && i === N - 1) { a.x += dx * f; a.y += dy * f; }
          else { a.x += dx * f * 0.5; a.y += dy * f * 0.5; b.x -= dx * f * 0.5; b.y -= dy * f * 0.5; }
        }
        pts[0].x = s.ax; pts[0].y = s.ay;
      }
      L.x = Math.max(s.w / 2 + 4, Math.min(vw - s.w / 2 - 4, L.x));
      L.y = Math.min(L.y, vh - s.h - 56); // room for the charms
      const q = pts[N - 2], target = -Math.atan2(L.x - q.x, L.y - q.y) * 0.75;
      s.av += (target - s.ang) * 0.09; s.av *= 0.86; s.ang += s.av;
      s.flip += (s.flipT - s.flip) * (s.reduce ? 1 : 0.14);
      // Snap the last fraction so a resting card sits exactly flat (no shimmer on its buttons)
      if (Math.abs(s.flipT - s.flip) < 0.05) s.flip = s.flipT;
      if (!s.drag && Math.abs(s.av) < 0.0004) { s.av = 0; if (Math.abs(s.ang) < 0.002) s.ang = 0; }
    };

    const draw = () => {
      const { pts } = s, L = pts[N];
      let d = `M${pts[0].x} ${pts[0].y}`;
      for (let i = 1; i < N; i++) { const a = pts[i], b = pts[i + 1]; d += ` Q${a.x} ${a.y} ${(a.x + b.x) / 2} ${(a.y + b.y) / 2}`; }
      d += ` L${L.x} ${L.y}`;
      strapRef.current?.setAttribute('d', d);
      edgeRef.current?.setAttribute('d', d);
      stitchRef.current?.setAttribute('d', d);
      const vx = L.x - s.lastX; s.lastX = L.x;
      const tilt = Math.abs(vx) < 0.05 ? 0 : Math.max(-28, Math.min(28, vx * 2.2));
      if (cardRef.current) {
        // Whole pixels and tidy angles: fractional values make the text and buttons wobble when they repaint
        const ang = Math.round(s.ang * 10000) / 10000, rot = Math.round((s.flip + tilt) * 100) / 100;
        cardRef.current.style.transform = `translate3d(${Math.round(L.x - s.w / 2)}px, ${Math.round(L.y)}px, 0) rotate(${ang}rad) rotateY(${rot}deg)`;
        // Charms swing the opposite way to the card
        cardRef.current.style.setProperty('--sw', `${Math.max(-50, Math.min(50, -s.av * 360 - vx * 2.4))}deg`);
      }
      return Math.abs(vx) + Math.abs(L.y - L.py) + Math.abs(s.av) * 40 + Math.abs(s.flipT - s.flip) * 0.1;
    };

    const loop = () => {
      s.raf = 0;
      if (s.reduce && !s.drag) { draw(); return; }
      step();
      const energy = draw();
      s.calm = energy < 0.04 && !s.drag ? s.calm + 1 : 0;
      if (s.calm < 40) s.raf = requestAnimationFrame(loop); // sleeps once it has settled
      else if (cardRef.current) cardRef.current.style.setProperty('--sw', '0deg');
    };
    const wake = () => { s.calm = 0; if (!s.raf) s.raf = requestAnimationFrame(loop); };
    (s as unknown as { wake: () => void }).wake = wake;

    layout(true); draw(); wake();
    let rt: ReturnType<typeof setTimeout>;
    const onResize = () => { clearTimeout(rt); rt = setTimeout(() => { layout(false); wake(); }, 120); };
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('resize', onResize); cancelAnimationFrame(s.raf); s.raf = 0; clearTimeout(rt); };
  }, [anchorX]);

  const wake = () => (sim.current as unknown as { wake?: () => void }).wake?.();
  const doFlip = () => {
    const s = sim.current;
    s.flipT = s.flipT ? 0 : 180;
    if (s.reduce) s.flip = s.flipT;
    setFlipped(s.flipT === 180);
    wake();
  };

  // Esc puts it away; focus the card when it arrives
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const f = setTimeout(() => cardRef.current?.focus({ preventScroll: true }), 300);
    return () => { document.removeEventListener('keydown', onKey); clearTimeout(f); };
  }, [onClose]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button,a,input,textarea,select,[data-nodrag]')) return;
    const s = sim.current, L = s.pts[N];
    s.drag = { x: L.x, y: L.y, ox: e.clientX - L.x, oy: e.clientY - L.y, sx: e.clientX, sy: e.clientY, t: Date.now(), moved: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
    wake();
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = sim.current;
    if (!s.drag) return;
    s.drag.x = e.clientX - s.drag.ox; s.drag.y = e.clientY - s.drag.oy;
    if (Math.hypot(e.clientX - s.drag.sx, e.clientY - s.drag.sy) > 6) s.drag.moved = true;
  };
  const onPointerUp = () => {
    const s = sim.current;
    if (!s.drag) return;
    const tap = !s.drag.moved && Date.now() - s.drag.t < 350;
    s.drag = null;
    if (tap) doFlip(); else wake();
  };

  const face = 'absolute inset-0 overflow-hidden rounded-[22px] [backface-visibility:hidden] [-webkit-backface-visibility:hidden]';
  const fs = dims.w / BASE_W; // font scale on small screens

  return (
    <div className={cn('fixed inset-0 z-[70] transition-opacity duration-500', closing && 'pointer-events-none opacity-0')} aria-modal="true" role="dialog" aria-label="Your ID card">
      {/* Backdrop: click to put the card away */}
      <div className="absolute inset-0 bg-zinc-950/25 backdrop-blur-[2px] dark:bg-black/50" onClick={onClose} />

      <div className={cn('absolute inset-0 transition-transform duration-500 [transition-timing-function:cubic-bezier(.55,0,.75,0)] pointer-events-none', closing && '-translate-y-[115%]')} style={{ perspective: 1200 }}>
        {/* The lanyard, with Backbone woven in */}
        <svg className="absolute inset-0 size-full overflow-visible" aria-hidden>
          <path ref={edgeRef} fill="none" stroke="#3B0A8C" strokeWidth={22} strokeLinecap="round" />
          <path ref={strapRef} id="di-strap" fill="none" stroke="#2B246D" strokeWidth={18} strokeLinecap="round" />
          <path ref={stitchRef} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth={15} strokeDasharray="2 5" strokeLinecap="butt" style={{ mixBlendMode: 'overlay' }} />
          <text fill="#fff" fontSize={9.5} fontWeight={700} letterSpacing={2.2} dominantBaseline="central" style={{ fontFamily: 'var(--font-sans)' }}>
            <textPath href="#di-strap" startOffset="8">{STRAP_TEXT}</textPath>
          </text>
        </svg>

        <div
          ref={cardRef}
          tabIndex={0}
          aria-label={flipped ? 'Back of your ID card. Press Enter to flip.' : 'Your ID card. Drag to swing it, press Enter or tap to flip it.'}
          onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); doFlip(); } }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="pointer-events-auto absolute left-0 top-0 cursor-grab touch-none select-none outline-none [transform-style:preserve-3d] active:cursor-grabbing focus-visible:[&>div]:ring-4 focus-visible:[&>div]:ring-brand/50"
          style={{ width: dims.w, height: dims.h, transformOrigin: '50% 0', willChange: 'transform' }}
        >
          {/* Metal clip */}
          <span aria-hidden className="absolute left-1/2 top-[-24px] z-10 h-9 w-8 -translate-x-1/2 rounded-md bg-gradient-to-r from-zinc-500 via-zinc-100 to-zinc-500 shadow-md ring-1 ring-black/20">
            <span className="absolute inset-x-1.5 bottom-1.5 h-2 rounded-sm bg-zinc-600/40" />
          </span>

          {/* Badge charms, hanging from the bottom edge */}
          {charms.length > 0 && (
            <div aria-hidden className="pointer-events-none absolute inset-x-0 -bottom-12 flex justify-center gap-5">
              {charms.map((c) => {
                const b = BADGES.find((x) => x.id === c.id)!;
                return (
                  <span key={c.id} title={`${b.name} · ${TIER_NAMES[c.tier]}`} className="flex origin-top flex-col items-center" style={{ transform: 'rotate(var(--sw, 0deg))' }}>
                    <span className="h-3.5 w-px bg-zinc-400" />
                    <span className={cn('flex size-9 items-center justify-center rounded-full bg-white text-lg shadow-md ring-[3px]', TIER_RING[c.tier])}>{b.emoji}</span>
                  </span>
                );
              })}
            </div>
          )}

          {/* FRONT */}
          <div className={cn(face, 'flex flex-col bg-[#FFFDF8] text-zinc-900 shadow-[0_24px_60px_-12px_rgba(40,10,90,0.45)] ring-1 ring-black/10 dark:text-gray-100', flipped && 'pointer-events-none')} style={{ fontSize: `${fs}rem` }}>
            <div className="relative h-[31%] shrink-0 overflow-hidden bg-gradient-to-br from-brand via-violet-600 to-fuchsia-600">
              <div aria-hidden className="absolute inset-0 text-white opacity-25 [background-image:repeating-radial-gradient(circle_at_100%_0%,transparent_0_18px,currentColor_18px_19px)]" />
              <div aria-hidden className="absolute -bottom-12 -left-8 size-36 rounded-full bg-cyan-300/40 blur-2xl" />
              <span aria-hidden className="absolute left-1/2 top-3 h-3 w-14 -translate-x-1/2 rounded-full bg-black/30 shadow-[inset_0_1px_3px_rgba(0,0,0,0.5)]" />
              <div className="absolute inset-x-4 top-8 flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  {companyLogoUrl
                    ? <img src={companyLogoUrl} alt="" className="size-6 shrink-0 rounded-md bg-white/90 object-contain p-0.5" />
                    : <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-white/20 text-[11px] font-bold text-white">{brand.charAt(0)}</span>}
                  <span className="truncate text-[10px] font-bold tracking-[0.18em] text-white">{brand}</span>
                </span>
                <span className="shrink-0 rounded-full border border-white/30 bg-white/15 px-2 py-0.5 text-[10px] font-semibold capitalize text-white">{role.toLowerCase()}</span>
              </div>
            </div>

            <div className="relative -mt-14 flex flex-col items-center px-5 text-center">
              <div className="relative">
                <div className="flex size-[108px] items-center justify-center overflow-hidden rounded-[28px] bg-gradient-to-br from-violet-500 to-purple-700 text-4xl font-semibold text-white shadow-xl ring-[5px] ring-[#FFFDF8]">
                  {avatarUrl ? <img src={avatarUrl} alt="" draggable={false} className="size-full object-cover" /> : initials}
                </div>
                <span className={cn('absolute -bottom-1 -right-1 size-5 rounded-full ring-4 ring-[#FFFDF8]', active ? 'bg-emerald-500' : 'bg-zinc-300')} />
              </div>
              <p className="mt-3 line-clamp-2 text-[1.35em] font-semibold leading-tight tracking-tight">{name}</p>
              <p className="mt-0.5 truncate text-[0.85em] text-zinc-500">{designation || <span className="capitalize">{role.toLowerCase()}</span>}</p>
              {p?.department && <span className="mt-2 rounded-full bg-violet-100 px-2.5 py-0.5 text-[0.72em] font-semibold text-violet-700 dark:text-violet-300">{p.department}</span>}
              <span className={cn('mt-3 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[0.75em] font-medium',
                active ? 'border-emerald-500/30 bg-emerald-50 text-emerald-700' : 'border-zinc-200 bg-zinc-50 text-zinc-500')}>
                <span className={cn('size-1.5 rounded-full', active ? 'animate-pulse bg-emerald-500' : 'bg-zinc-400')} />
                {active && t?.activeSession ? `On the clock since ${time(t.activeSession.clockIn)}` : 'Off the clock'}
              </span>
            </div>

            <div className="mt-auto px-5 pb-4">
              <div className="mb-2 flex items-end justify-between text-[0.68em] text-zinc-500">
                <span>{p?.joiningDate ? <>Since <b className="text-zinc-800 dark:text-gray-200">{new Date(p.joiningDate).getFullYear()}</b></> : 'Staff ID'}</span>
                <span className="font-medium text-brand">Tap to flip ↻</span>
              </div>
              <div aria-hidden className="h-8 rounded-sm bg-[repeating-linear-gradient(90deg,#18181b_0_2px,transparent_2px_5px,#18181b_5px_6px,transparent_6px_10px,#18181b_10px_13px,transparent_13px_15px)] opacity-90" />
            </div>
          </div>

          {/* BACK */}
          <div className={cn(face, '[transform:rotateY(180deg)] flex flex-col bg-white text-zinc-900 shadow-[0_24px_60px_-12px_rgba(40,10,90,0.45)] ring-1 ring-black/10 dark:bg-surface-dark-2 dark:text-white dark:ring-white/10', !flipped && 'pointer-events-none')} style={{ fontSize: `${fs}rem` }}>
            <div className="relative flex h-11 shrink-0 items-center justify-between bg-gradient-to-r from-brand to-fuchsia-600 px-4 text-white">
              <span aria-hidden className="absolute left-1/2 top-1.5 h-2.5 w-12 -translate-x-1/2 rounded-full bg-black/30" />
              <span className="text-[10px] font-bold tracking-[0.18em]">{brand}</span>
              <button onClick={doFlip} className="mt-2 inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-semibold hover:bg-white/30"><RotateCcw className="size-3" /> Front</button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 py-3">
              {/* Today */}
              <section>
                <p className="mb-1.5 text-[0.68em] font-semibold uppercase tracking-wider text-zinc-400">Today</p>
                {isPreviewing ? (
                  <p className="text-[0.8em] text-zinc-500">You're previewing someone else, so clocking in is turned off.</p>
                ) : today.isLoading ? (
                  <div className="h-[62px] animate-pulse rounded-xl bg-zinc-100 dark:bg-white/5" />
                ) : active ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-50 p-2.5 dark:bg-emerald-500/10">
                    <div className="min-w-0">
                      <p className="text-[0.9em] font-semibold">{formatWorkedTime(workedMins)} today</p>
                      <p className="text-[0.72em] text-zinc-500">In since {t?.activeSession ? time(t.activeSession.clockIn) : '–'}</p>
                    </div>
                    <button onClick={() => clockOut.mutate()} disabled={clockOut.isPending} className="shrink-0 rounded-lg border border-black/10 bg-white px-2.5 py-1.5 text-[0.75em] font-medium hover:bg-zinc-50 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10">
                      {clockOut.isPending ? 'Clocking out…' : 'Clock out'}
                    </button>
                  </div>
                ) : mustClockIn ? (
                  <div data-nodrag>
                    <SwipeToClockIn name={name} avatarUrl={avatarUrl} label={(t?.sessions.length ?? 0) > 0 ? 'Swipe to clock back in' : 'Swipe to clock in'} onComplete={() => clockIn.mutateAsync('OFFICE')} />
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[0.8em] text-zinc-500">Clocking in is optional for you.</p>
                    <button onClick={() => clockIn.mutate('OFFICE')} disabled={clockIn.isPending} className="shrink-0 rounded-lg border border-black/10 px-2.5 py-1.5 text-[0.75em] font-medium hover:bg-zinc-50 dark:border-white/10 dark:hover:bg-white/5">Clock in</button>
                  </div>
                )}
              </section>

              {/* Details */}
              <section>
                <p className="mb-1.5 text-[0.68em] font-semibold uppercase tracking-wider text-zinc-400">Details</p>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[0.78em]">
                  <dt className="text-zinc-400">Email</dt><dd className="truncate">{p?.email ?? '–'}</dd>
                  <dt className="text-zinc-400">Phone</dt><dd className="truncate">{p?.phone || '–'}</dd>
                  <dt className="text-zinc-400">Reports to</dt><dd className="truncate">{p?.manager?.name ?? '–'}</dd>
                  <dt className="text-zinc-400">Joined</dt><dd className="truncate">{p?.joiningDate ? longDate(p.joiningDate) : '–'}</dd>
                </dl>
              </section>

              {/* Shortcuts */}
              <section className="grid grid-cols-4 gap-1.5">
                {LINKS.map(({ href, label, icon: Icon, tone }) => (
                  <Link key={href} href={href} onClick={onClose} className="flex flex-col items-center gap-1 rounded-xl border border-black/5 bg-zinc-50 px-1 py-1.5 text-center text-[0.66em] font-medium leading-tight transition-colors hover:border-black/10 hover:bg-white dark:border-white/5 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-black/10 p-0.5 dark:border-white/10">
                      <span className={cn('flex size-full items-center justify-center rounded-[4px] bg-gradient-to-br text-white', tone)}><Icon className="size-3.5" /></span>
                    </span>
                    {label}
                  </Link>
                ))}
              </section>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-black/5 px-3 py-2 dark:border-white/10">
              {canPreview ? (
                <button onClick={() => { onClose(); setPickerOpen(true); }} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[0.75em] font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/5"><Eye className="size-3.5" /> View as…</button>
              ) : <span />}
              <button onClick={() => { onClose(); forgetSignedInUser(); signOut({ callbackUrl: '/login', redirect: true }); }} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[0.75em] font-medium text-status-absent hover:bg-red-50 dark:hover:bg-red-950/40"><LogOut className="size-3.5" /> Sign out</button>
            </div>
          </div>
        </div>
      </div>

      {/* Hint + put-away button */}
      <div className={cn('pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4 transition-opacity duration-300', closing && 'opacity-0')}>
        <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-white/20 bg-zinc-900/80 py-1.5 pl-4 pr-1.5 text-xs text-white shadow-lg backdrop-blur-md">
          <span className="hidden sm:inline">Drag to swing · tap to flip · Esc to close</span>
          <span className="sm:hidden">Tap to flip</span>
          <button onClick={onClose} className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 font-medium hover:bg-white/25"><X className="size-3.5" /> Put away</button>
        </div>
      </div>
    </div>
  );
}
