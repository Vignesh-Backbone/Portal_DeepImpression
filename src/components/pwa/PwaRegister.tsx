'use client';

import { useEffect } from 'react';

/** Registers the service worker that makes the portal installable and delivers phone/desktop alerts. */
export function PwaRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const register = () => { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* not fatal */ }); };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }, []);
  return null;
}
