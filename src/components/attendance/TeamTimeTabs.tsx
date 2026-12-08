'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Activity, CalendarDays, CalendarRange, Video } from 'lucide-react';
import { cn } from '@/lib/utils';
import { mayOpenActivity } from '@/lib/activity/heat';
import { useAuth } from '@/hooks/useAuth';

const TABS = [
  { href: '/attendance/team',          label: 'Daily',    icon: CalendarDays  },
  { href: '/attendance/team/timeline', label: 'Timeline', icon: CalendarRange },
  { href: '/attendance/team/meetings', label: 'Meetings', icon: Video },
] as const;
const ACTIVITY = { href: '/attendance/team/activity', label: 'Activity', icon: Activity } as const;

/**
 * Switches between the one-day view, the full-month timeline and the team's meetings (admins), plus the
 * Activity heat map, which only the people given the "activity" module see.
 */
export function TeamTimeTabs() {
  const pathname = usePathname();
  const { isAdmin } = useAuth();
  const { data: session } = useSession();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tabs = [...(isAdmin ? TABS : []), ...(mayOpenActivity((session?.user as any)?.moduleAccess) ? [ACTIVITY] : [])];
  if (tabs.length < 2) return null;
  return (
    <div className="inline-flex items-center gap-1 bg-gray-100 dark:bg-surface-dark-3 rounded-lg p-1">
      {tabs.map(({ href, label, icon: Icon }) => {
        const active = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors duration-150',
              active
                ? 'bg-white dark:bg-surface-dark-2 text-gray-900 dark:text-white shadow-sm'
                : 'text-gray-500 dark:text-violet-300/55 hover:text-gray-700 dark:hover:text-violet-100/80',
            )}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </Link>
        );
      })}
    </div>
  );
}
