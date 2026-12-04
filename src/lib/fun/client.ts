'use client';

import { useSyncExternalStore } from 'react';

/**
 * The per-person "Fun features" switch (Settings → Appearance), kept in the browser.
 * Off = no confetti, no automatic ID-card drop, no swinging extras. Reduced-motion
 * users get the same calm behaviour automatically.
 */
const KEY = 'di-fun';
const EVENT = 'di-fun-change';

function read(): boolean {
  if (typeof window === 'undefined') return true;
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}

export function setFunEnabled(on: boolean) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb); };
}

/** The switch itself (what the person chose). */
export function useFunSetting(): boolean {
  return useSyncExternalStore(subscribe, read, () => true);
}

/** Whether to actually play fun motion right now: switch on and no reduced-motion preference. */
export function funEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return read() && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const COLORS = ['#8E51FF', '#A684FF', '#10B981', '#F59E0B', '#F43F5E', '#06B6D4', '#FBBF24'];

/**
 * A short confetti burst. `x`/`y` are viewport pixels (defaults: centre-top third).
 * Draws on a temporary full-screen canvas that removes itself.
 */
export function celebrate(opts: { x?: number; y?: number; count?: number; spread?: number } = {}) {
  if (!funEnabled()) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = window.innerWidth, H = window.innerHeight;
  const canvas = document.createElement('canvas');
  canvas.width = W * dpr; canvas.height = H * dpr;
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '9999' });
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) { canvas.remove(); return; }
  ctx.scale(dpr, dpr);

  const ox = opts.x ?? W / 2, oy = opts.y ?? H / 3;
  const spread = (opts.spread ?? 70) * (Math.PI / 180);
  const parts = Array.from({ length: opts.count ?? 90 }, () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * spread * 2;
    const v = 6 + Math.random() * 7;
    return {
      x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      w: 5 + Math.random() * 5, h: 3 + Math.random() * 4,
      r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4,
      c: COLORS[(Math.random() * COLORS.length) | 0],
    };
  });

  const start = performance.now();
  const frame = (now: number) => {
    const t = now - start;
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = t > 1300 ? Math.max(0, 1 - (t - 1300) / 500) : 1;
    for (const p of parts) {
      p.vy += 0.28; p.vx *= 0.985; p.vy *= 0.985;
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (t < 1800) requestAnimationFrame(frame); else canvas.remove();
  };
  requestAnimationFrame(frame);
  // Safety net if frames stop (hidden tab)
  setTimeout(() => canvas.remove(), 4000);
}

/** Confetti from the middle of an element. */
export function celebrateAt(el: Element | null, opts: { count?: number; spread?: number } = {}) {
  if (!el) return celebrate(opts);
  const r = el.getBoundingClientRect();
  celebrate({ ...opts, x: r.left + r.width / 2, y: r.top + r.height / 2 });
}
