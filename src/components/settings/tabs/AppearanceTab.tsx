'use client';

import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { setFunEnabled, useFunSetting } from '@/lib/fun/client';
import { useUIStore, type Theme } from '@/store/useUIStore';

// ── Appearance tab ────────────────────────────────────────────────────────────

export function AppearanceTab() {
  const { theme, setTheme } = useUIStore();
  const funOn = useFunSetting();

  const themes: { value: Theme; label: string; bg: string; preview: string }[] = [
    { value: 'light',  label: 'Light',  bg: 'bg-white',        preview: 'bg-gray-100' },
    { value: 'dark',   label: 'Dark',   bg: 'bg-canvas-dark',  preview: 'bg-surface-dark-3' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Theme</h2>
        <div className="flex gap-4">
          {themes.map((t) => (
            <button
              key={t.value}
              onClick={() => setTheme(t.value)}
              className={cn(
                'flex flex-col items-center gap-2 p-1 rounded-xl border-2 transition-colors duration-150',
                theme === t.value ? 'border-brand' : 'border-gray-200 dark:border-violet-900/40 hover:border-gray-300 dark:hover:border-violet-800/40',
              )}
            >
              {/* Preview thumbnail */}
              <div className={cn('w-28 h-20 rounded-lg overflow-hidden border border-gray-200 dark:border-violet-900/40', t.bg)}>
                <div className="flex h-full">
                  <div className={cn('w-8 h-full', t.value === 'dark' ? 'bg-sidebar-bg' : 'bg-gray-200')} />
                  <div className="flex-1 p-2 space-y-1.5">
                    <div className={cn('h-2 rounded', t.preview)} />
                    <div className={cn('h-2 rounded w-3/4', t.preview)} />
                    <div className={cn('h-2 rounded w-1/2', t.preview)} />
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {theme === t.value && <Check className="w-3 h-3 text-brand" />}
                <span className="text-xs font-medium text-gray-700 dark:text-violet-200/70">{t.label}</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div>
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">Fun features</h2>
        <p className="mb-3 text-xs text-gray-500 dark:text-violet-300/55">Confetti when you finish a task, the ID card dropping in each morning, and Pixel strolling on Home. Payroll, Finance and Passwords never have any of this.</p>
        <button
          role="switch"
          aria-checked={funOn}
          onClick={() => setFunEnabled(!funOn)}
          className="flex items-center gap-3 rounded-xl border border-gray-200 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:border-violet-900/40 dark:hover:bg-surface-dark-3"
        >
          <span className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors', funOn ? 'bg-brand' : 'bg-gray-300 dark:bg-zinc-700')}>
            <span className={cn('absolute top-0.5 size-5 rounded-full bg-white shadow transition-all', funOn ? 'left-[22px]' : 'left-0.5')} />
          </span>
          <span className="text-sm font-medium text-gray-900 dark:text-white">{funOn ? 'On' : 'Off'}</span>
        </button>
      </div>
    </div>
  );
}
