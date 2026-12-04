'use client';

import { useEffect } from 'react';

const FRAMES = 20;
const SIZE = 32;
const FRAME_MS = 70;

/**
 * Plays the favicon's little hop + sparkle in the browser tab.
 * Firefox animates /favicon.gif by itself; Chrome and Edge only show a GIF's first frame, so here the frames
 * (from /favicon-sprite.png) are swapped in for one run: when the page opens, when you come back to the tab,
 * and when a new notification arrives (window event "di-favicon-play"). Then it rests, so it never flickers all day.
 */
export function FaviconAnimator() {
  useEffect(() => {
    if (/firefox/i.test(navigator.userAgent)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const img = new Image();
    img.src = '/favicon-sprite.png';
    const canvas = document.createElement('canvas');
    canvas.width = SIZE; canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    let frames: string[] = [];
    let timer: ReturnType<typeof setInterval> | undefined;

    img.onload = () => {
      if (!ctx) return;
      frames = Array.from({ length: FRAMES }, (_, i) => {
        ctx.clearRect(0, 0, SIZE, SIZE);
        ctx.drawImage(img, i * SIZE, 0, SIZE, SIZE, 0, 0, SIZE, SIZE);
        return canvas.toDataURL('image/png');
      });
      setTimeout(play, 600);
    };

    function links(): HTMLLinkElement[] {
      return Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]'));
    }

    function play() {
      if (!frames.length || timer) return;
      const els = links();
      if (!els.length) return;
      const original = els.map((l) => l.href);
      let i = 0;
      timer = setInterval(() => {
        if (i >= FRAMES) {
          clearInterval(timer); timer = undefined;
          els.forEach((l, k) => { l.href = original[k]; });
          return;
        }
        els.forEach((l) => { l.href = frames[i]; });
        i++;
      }, FRAME_MS);
    }

    const onVisible = () => { if (document.visibilityState === 'visible') play(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('di-favicon-play', play);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('di-favicon-play', play);
      if (timer) clearInterval(timer);
    };
  }, []);
  return null;
}
