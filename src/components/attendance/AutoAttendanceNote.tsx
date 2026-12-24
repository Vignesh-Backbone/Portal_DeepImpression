'use client';

import { useEffect, useState } from 'react';
import { Laptop } from 'lucide-react';
import { idleDetectorClass, isLaptop } from './ActivityTracker';

/** On the Attendance card: says that an open Desk on a laptop clocks in and out by itself, and offers the
 *  browser's "see when you step away" permission where it exists (Chrome, Edge). */
export function AutoAttendanceNote() {
  const [laptop, setLaptop] = useState(false);
  const [ask, setAsk] = useState(false);

  useEffect(() => {
    setLaptop(isLaptop());
    if (!idleDetectorClass()) return;
    navigator.permissions?.query({ name: 'idle-detection' as PermissionName })
      .then((p) => setAsk(p.state === 'prompt')).catch(() => {});
  }, []);

  if (!laptop) return null;
  const allow = async () => {
    const D = idleDetectorClass();
    if (!D) return;
    const r = await D.requestPermission().catch(() => 'denied' as const);
    setAsk(false);
    if (r === 'granted') window.location.reload();
  };

  return (
    <div className="flex items-start gap-2 max-w-[240px] text-xs text-gray-400 dark:text-violet-300/45">
      <Laptop className="w-3.5 h-3.5 shrink-0 mt-0.5" />
      <p className="leading-snug">
        Keep Desk open on your laptop: it clocks you in when you start and out when the laptop sleeps.
        {ask && (
          <>
            {' '}
            <button onClick={allow} className="text-brand font-medium hover:underline">Also stop when I step away</button>
          </>
        )}
      </p>
    </div>
  );
}
