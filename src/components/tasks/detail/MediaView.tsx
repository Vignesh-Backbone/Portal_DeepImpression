'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, ImageOff, X } from 'lucide-react';
import type { MediaKind } from '@/lib/taskMedia';

/** A picture or video from a task description. Pictures open large when clicked; videos play right here. */
export function MediaView({ kind, id }: { kind: MediaKind; id: string }) {
  const src = `/api/media/${id}`;
  const [failed, setFailed] = useState(false);
  const [big, setBig] = useState(false);

  useEffect(() => {
    if (!big) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setBig(false); } };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [big]);

  if (failed) {
    return (
      <span className="inline-flex items-center gap-2 rounded-lg border border-dashed border-gray-300 dark:border-violet-900/50 px-3 py-2 text-xs text-gray-500 dark:text-violet-300/60" onClick={(e) => e.stopPropagation()}>
        <ImageOff className="w-4 h-4" /> This {kind} could not be loaded.
      </span>
    );
  }

  if (kind === 'video') {
    return (
      // eslint-disable-next-line jsx-a11y/media-has-caption
      <video src={src} controls preload="metadata" onClick={(e) => e.stopPropagation()} onError={() => setFailed(true)}
        className="block max-w-full max-h-80 rounded-lg border border-gray-200 dark:border-violet-900/40 bg-black" />
    );
  }

  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Pasted screenshot" loading="lazy" onError={() => setFailed(true)}
        onClick={(e) => { e.stopPropagation(); setBig(true); }}
        className="block max-w-full max-h-72 rounded-lg border border-gray-200 dark:border-violet-900/40 cursor-zoom-in" />
      {big && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4" onClick={(e) => { e.stopPropagation(); setBig(false); }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="Pasted screenshot, full size" className="max-h-full max-w-full rounded-lg shadow-2xl" onClick={(e) => e.stopPropagation()} />
          <div className="absolute top-4 right-4 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <a href={src} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/10 text-white text-sm hover:bg-white/20"><ExternalLink className="w-4 h-4" /> Open</a>
            <button type="button" onClick={() => setBig(false)} className="grid place-items-center size-9 rounded-lg bg-white/10 text-white hover:bg-white/20" aria-label="Close"><X className="w-5 h-5" /></button>
          </div>
        </div>
      )}
    </>
  );
}
