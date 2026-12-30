'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Snowflake } from 'lucide-react';
import { cn } from '@/lib/utils';
import { festiveState } from '@/lib/fun/festive';
import { useFunSetting } from '@/lib/fun/client';

/**
 * Snow over the whole Desk. Switched off since 30 Dec 2026 (festiveState().snow is always false). It never takes a click (pointer-events: none), is light
 * (at most 70 flakes), stops while the tab is hidden, and is off for anyone with "Fun features" off, with reduced
 * motion, or who pressed the snowflake in the header.
 */
const KEY = 'di-snow';
const EVENT = 'di-snow-change';

function read(): boolean {
  if (typeof window === 'undefined') return true;
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb); };
}
function useSnowSetting(): boolean {
  return useSyncExternalStore(subscribe, read, () => true);
}
function setSnow(on: boolean) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
  window.dispatchEvent(new Event(EVENT));
}

/** True only in the browser, in the snow season. Read after mount so the server and the browser agree. */
function useSnowSeason(): boolean {
  const [season, setSeason] = useState(false);
  useEffect(() => { setSeason(!!festiveState(new Date())?.snow); }, []);
  return season;
}

interface Flake { x: number; y: number; r: number; v: number; phase: number; sway: number; crystal: boolean; rot: number }

export function Snowfall() {
  const season = useSnowSeason();
  const fun = useFunSetting();
  const snow = useSnowSetting();
  const ref = useRef<HTMLCanvasElement>(null);
  const on = season && fun && snow;

  useEffect(() => {
    if (!on) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    let W = 0, H = 0, raf = 0, last = 0, wind = 0, windTarget = 0, lastX: number | null = null;
    let flakes: Flake[] = [];

    const make = (anywhere: boolean): Flake => {
      const depth = Math.random();                       // 0 = far and slow, 1 = near and fast
      const crystal = depth > 0.93;
      return {
        x: Math.random() * W,
        y: anywhere ? Math.random() * H : -12,
        r: crystal ? 5 + Math.random() * 3 : 1 + depth * 2.4,
        v: 18 + depth * 46,
        phase: Math.random() * Math.PI * 2,
        sway: 6 + Math.random() * 16,
        crystal,
        rot: Math.random() * Math.PI,
      };
    };

    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const want = Math.min(70, Math.round((W * H) / 26_000));
      flakes = Array.from({ length: want }, () => make(true));
    };

    // The snow leans the way the pointer moves, then settles
    const onMove = (e: PointerEvent) => {
      if (lastX !== null) windTarget = Math.max(-40, Math.min(40, (e.clientX - lastX) * 2.2));
      lastX = e.clientX;
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      wind += (windTarget - wind) * 0.04;
      windTarget *= 0.97;
      const dark = document.documentElement.classList.contains('dark');
      // White snow cannot be seen on a white page, so the light theme gets a soft blue
      const rgb = dark ? '255,255,255' : '120,150,214';
      ctx.clearRect(0, 0, W, H);
      for (const f of flakes) {
        f.y += f.v * dt;
        f.phase += dt * 0.9;
        f.x += (Math.sin(f.phase) * f.sway + wind * (f.r / 3)) * dt;
        if (f.y > H + 12) Object.assign(f, make(false));
        if (f.x < -12) f.x = W + 12; else if (f.x > W + 12) f.x = -12;
        const alpha = f.crystal ? 0.55 : 0.35 + (f.r / 3.4) * 0.5;
        if (f.crystal) {
          f.rot += dt * 0.5;
          ctx.save();
          ctx.translate(f.x, f.y); ctx.rotate(f.rot);
          ctx.strokeStyle = `rgba(${rgb},${alpha})`; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
          ctx.beginPath();
          for (let i = 0; i < 3; i++) {
            const a = (i * Math.PI) / 3;
            ctx.moveTo(-Math.cos(a) * f.r, -Math.sin(a) * f.r);
            ctx.lineTo(Math.cos(a) * f.r, Math.sin(a) * f.r);
          }
          ctx.stroke();
          ctx.restore();
        } else {
          ctx.fillStyle = `rgba(${rgb},${alpha})`;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
        }
      }
      raf = requestAnimationFrame(frame);
    };

    const onVisible = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) { last = 0; raf = requestAnimationFrame(frame); }
    };

    size();
    raf = requestAnimationFrame(frame);
    window.addEventListener('resize', size);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', size);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [on]);

  if (!on) return null;
  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-40 h-screen w-screen print:hidden" />;
}

/** The snowflake in the header: one press stops or starts the snow for this browser. Only there in the season. */
export function SnowToggle() {
  const season = useSnowSeason();
  const fun = useFunSetting();
  const snow = useSnowSetting();
  if (!season || !fun) return null;
  return (
    <button
      type="button"
      onClick={() => setSnow(!snow)}
      aria-pressed={snow}
      aria-label={snow ? 'Stop the snow' : 'Let it snow'}
      title={snow ? 'Stop the snow' : 'Let it snow'}
      className="rounded-lg p-2 text-gray-500 transition-colors duration-150 hover:bg-gray-100 active:scale-[0.98] dark:text-violet-300/70 dark:hover:bg-surface-dark-3"
    >
      <Snowflake className={cn('size-4', snow ? 'text-sky-500' : 'opacity-50')} />
    </button>
  );
}
