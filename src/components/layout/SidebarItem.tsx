'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

interface SidebarItemProps {
  href:      string;
  label:     string;
  icon:      LucideIcon;
  collapsed: boolean;
  onClick?:  () => void;
  /** Longer matches win, so /attendance/team does not also light up /attendance. */
  exact?:    boolean;
  /** A whole page of its own (a full dashboard): opens in a new tab, as a plain link. */
  newTab?:   boolean;
}

/** Whether `href` is the section the user is in (the most specific nav item wins). */
export function isActivePath(pathname: string | null, href: string, exact = false): boolean {
  if (!pathname) return false;
  if (pathname === href) return true;
  return !exact && href !== '/dashboard' && pathname.startsWith(href + '/');
}

export function SidebarItem({ href, label, icon: Icon, collapsed, onClick, exact, newTab }: SidebarItemProps) {
  const pathname = usePathname();
  const active = isActivePath(pathname, href, exact);

  return (
    <Link
      href={href}
      onClick={onClick}
      {...(newTab ? { target: '_blank', rel: 'noopener', prefetch: false } : {})}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      className={cn(
        // Nexora-style: the active item (and hover) lifts into a small raised card
        'group relative flex h-9 items-center gap-3 rounded-lg border px-3 text-[13.5px] transition-all duration-150 active:scale-[0.99]',
        active
          ? 'border-black/10 bg-white font-medium text-zinc-950 shadow-sm dark:border-white/10 dark:bg-white/[0.08] dark:text-white'
          : 'border-transparent text-zinc-600 hover:border-black/10 hover:bg-white hover:text-zinc-950 hover:shadow-sm dark:text-zinc-400 dark:hover:border-white/10 dark:hover:bg-white/[0.05] dark:hover:text-white',
        collapsed && 'justify-center px-0',
      )}
    >
      <Icon className={cn('size-[18px] shrink-0 transition-colors', active ? 'text-brand' : 'text-zinc-500 group-hover:text-zinc-800 dark:group-hover:text-zinc-200')} />
      {!collapsed && <span className="truncate">{label}</span>}
    </Link>
  );
}
