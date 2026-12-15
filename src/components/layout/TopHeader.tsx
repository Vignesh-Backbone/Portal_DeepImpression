'use client';

import { useRef, useState, useEffect, Suspense } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, CheckSquare, MessageCircle, PanelLeft, Search, Sun, Moon } from 'lucide-react';
import { useChatUnread } from '@/hooks/useChat';
import { ChatAlerts } from '@/components/chat/ChatAlerts';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/store/useUIStore';
import { useNotificationStore } from '@/store/useNotificationStore';
import { NotificationCenter } from '@/components/layout/NotificationCenter';
import { useNotifications } from '@/hooks/useNotifications';
import { useAuth } from '@/hooks/useAuth';
import { IdCardDock } from '@/components/layout/IdCardDock';
import { CommandPalette } from '@/components/layout/CommandPalette';
import { FlightChip } from '@/components/fun/Flights';
import { useTaskPanelStore } from '@/store/useTaskPanelStore';
import { useDashboardOverview } from '@/hooks/useDashboard';

// ── Route → title map ─────────────────────────────────────────────────────────

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard':         'Dashboard',
  '/profile':           'Profile',
  '/attendance':        'My Time',
  '/attendance/leaves': 'Time Off',
  '/attendance/team':   'Team Time',
  '/attendance/team/timeline': 'Team Timeline',
  '/attendance/team/meetings': 'Team Meetings',
  '/attendance/team/activity': 'Team Activity',
  '/holidays':          'Holidays',
  '/meta-ads':          'Meta Ads',
  '/clients':           'Client Directory',
  '/payslips':          'Payslips',
  '/payroll/admin':     'Payroll',
  '/reports':           'Reports',
  '/tasks':             'Task Board',
  '/tasks/templates':   'Task templates',
  '/tasks/recurring':   'Recurring tasks',
  '/hr':                'People Directory',
  '/communication':     'Workspace',
  '/approvals':         'Approvals',
  '/birthdays':         'Birthdays',
  '/vault':             'Passwords',
  '/settings':          'Settings',
  '/notifications':     'Notifications',
  '/leaves':            'Time Off',
};

/**
 * Derives the page title directly from the current pathname.
 * Tries exact match first, then longest-prefix match to handle
 * dynamic segments like /hr/[employeeId] → "People Directory".
 */
function resolveTitle(pathname: string): string {
  // 1. Exact match
  if (ROUTE_TITLES[pathname]) return ROUTE_TITLES[pathname];

  // 2. Longest prefix match (avoids /attendance matching /attendance/leaves wrong)
  const match = Object.keys(ROUTE_TITLES)
    .filter((route) => pathname.startsWith(route + '/') || pathname === route)
    .sort((a, b) => b.length - a.length)[0]; // longest wins

  return match ? ROUTE_TITLES[match] : 'Backbone';
}

// ── Notification bell with shake animation ───────────────────────────────────

function TasksButton() {
  const { data } = useDashboardOverview();
  const openList = useTaskPanelStore((st) => st.openList);
  const sheetOpen = useTaskPanelStore((st) => !!st.list);
  const open = data?.myOpen ?? 0;
  // Opens my open tasks right here, over the current page (not the whole Task Board)
  return (
    <button
      type="button"
      onClick={() => openList()}
      title="My open tasks"
      className={cn(
        'mr-1 inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150',
        sheetOpen
          ? 'border-brand/40 bg-brand/10 text-brand dark:text-violet-200'
          : 'border-black/10 text-zinc-600 hover:border-brand/40 hover:text-brand dark:border-white/10 dark:text-zinc-300 dark:hover:text-white',
      )}
    >
      <CheckSquare className="size-4" />
      <span className="hidden sm:inline">My tasks</span>
      {open > 0 && <span className="rounded-full bg-brand px-1.5 py-px text-[10px] font-semibold tabular-nums text-white">{open > 99 ? '99+' : open}</span>}
    </button>
  );
}

function ChatButton() {
  const pathname = usePathname();
  const onChat = pathname?.startsWith('/chat');
  const { data } = useChatUnread();
  const n = data?.total ?? 0;
  return (
    <Link
      href="/chat"
      title={n ? `${n} unread chat message${n === 1 ? '' : 's'}` : 'Chat'}
      className={cn(
        'relative mr-1 inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150',
        onChat ? 'bg-brand/10 text-brand' : 'text-zinc-600 hover:bg-black/5 hover:text-brand dark:text-zinc-300 dark:hover:bg-white/5 dark:hover:text-white',
      )}
    >
      <MessageCircle className="size-[18px]" />
      {n > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-semibold leading-4 text-white tabular-nums">{n > 99 ? '99+' : n}</span>}
    </Link>
  );
}

function NotificationBell() {
  const [open, setOpen]   = useState(false);
  const [shake, setShake] = useState(false);
  const { unreadCount }   = useNotificationStore();
  const prevCount = useRef(unreadCount);

  // Initialise notifications on mount
  useNotifications();

  // Swing like a hanging bell whenever the count goes up
  useEffect(() => {
    const grew = unreadCount > prevCount.current;
    prevCount.current = unreadCount;
    if (!grew) return;
    setShake(true);
    const t = setTimeout(() => setShake(false), 1300);
    return () => clearTimeout(t);
  }, [unreadCount]);

  return (
    <>
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'relative p-2 rounded-lg text-gray-500 dark:text-violet-300/70 hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-colors duration-150 active:scale-[0.98]',
        )}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} new` : 'Notifications'}
      >
        <span className={cn('block origin-top', shake && 'animate-bell-swing')}><Bell className="w-5 h-5" /></span>
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 min-w-[14px] h-3.5 bg-status-absent text-white text-[9px] font-semibold rounded-full flex items-center justify-center px-0.5 border border-white dark:border-surface-dark">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>
      {typeof document !== 'undefined' && createPortal(
        <NotificationCenter open={open} onClose={() => setOpen(false)} />,
        document.body,
      )}
    </>
  );
}

// ── Theme toggle button ───────────────────────────────────────────────────────

function ThemeToggle() {
  const { theme, toggleTheme } = useUIStore();
  const isDark = theme === 'dark';

  return (
    <button
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className="p-2 rounded-lg text-gray-500 dark:text-violet-300/70 hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-colors duration-150 active:scale-[0.98]"
    >
      {isDark
        ? <Sun  className="w-4 h-4 text-amber-400" />
        : <Moon className="w-4 h-4" />}
    </button>
  );
}

// ── TopHeader ─────────────────────────────────────────────────────────────────

export function TopHeader() {
  // The effective user: while an Admin previews the portal as someone, this is that person.
  const { user: effectiveUser, realIsAdmin } = useAuth();
  const su = (effectiveUser ?? undefined) as Record<string, unknown> | undefined;

  const pathname    = usePathname();
  const { setMobileMenuOpen, toggleSidebar } = useUIStore();

  // Always derive title from pathname — never rely on Zustand currentPageTitle
  // which is never updated by pages and defaults to 'Dashboard'.
  const pageTitle = resolveTitle(pathname ?? '/dashboard');

  const name      = (su?.name      as string | undefined) ?? 'User';
  const role      = (su?.role      as string | undefined) ?? 'EMPLOYEE';
  const avatarUrl = (su?.avatarUrl as string | null | undefined) ?? null;
  const designation = (su?.designation as string | null | undefined) ?? null;

  // ⌘K / Ctrl+K anywhere opens search + quick answers
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform));
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen((v) => !v); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Keyboard jumps: G then T = Task Board, G then D = Dashboard, G then M = My Time
  const router = useRouter();
  useEffect(() => {
    let armed = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const k = e.key.toLowerCase();
      if (k === 'g') { armed = Date.now(); return; }
      if (armed && Date.now() - armed < 1200) {
        const to = k === 't' ? '/tasks' : k === 'd' ? '/dashboard' : k === 'm' ? '/attendance' : null;
        armed = 0;
        if (to) { e.preventDefault(); router.push(to); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-black/10 bg-white/80 px-4 backdrop-blur-md dark:border-white/10 dark:bg-surface-dark/80 lg:px-5">

      {/* Sidebar toggle: opens the drawer on a phone, collapses the sidebar on a desktop */}
      <button
        onClick={() => {
          if (typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches) toggleSidebar();
          else setMobileMenuOpen(true);
        }}
        className="-ml-1 flex size-8 shrink-0 items-center justify-center rounded-md text-zinc-500 transition-colors duration-150 hover:bg-black/5 hover:text-zinc-900 active:scale-[0.97] dark:hover:bg-white/10 dark:hover:text-white"
        aria-label="Toggle sidebar"
      >
        <PanelLeft className="size-[18px]" />
      </button>
      <div className="hidden h-5 w-px bg-black/10 dark:bg-white/10 md:block" />

      {/* Page title */}
      <h1 className="hidden shrink-0 truncate text-sm font-medium text-zinc-900 dark:text-white md:block">
        {pageTitle}
      </h1>

      {/* Search + ask — opens the command palette (also ⌘K / Ctrl+K) */}
      <div className="flex-1 flex justify-center px-2">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="relative hidden h-9 w-full max-w-sm items-center rounded-lg border border-black/10 pl-9 pr-14 text-left text-sm text-zinc-400 transition-colors duration-150 hover:border-brand/40 hover:bg-white dark:border-white/10 dark:hover:bg-white/5 md:flex"
        >
          <Search className="absolute left-3.5 w-4 h-4 text-gray-400 dark:text-violet-300/50" />
          <span className="truncate">Search, or ask “what&apos;s due this week?”</span>
          <kbd className="absolute right-3 text-[11px] text-gray-400 dark:text-violet-300/50 bg-white dark:bg-surface-dark-3 border border-gray-200 dark:border-white/10 rounded px-1.5 py-0.5 font-mono leading-none">
            {isMac ? '⌘K' : 'Ctrl K'}
          </kbd>
        </button>
        <button type="button" onClick={() => setPaletteOpen(true)} aria-label="Search" className="ml-auto flex size-8 items-center justify-center rounded-md text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10 md:hidden">
          <Search className="size-[18px]" />
        </button>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

      {/* Right actions */}
      <div className="flex items-center gap-1 shrink-0">

        {/* One click to the Task Board from anywhere, with your open count */}
        <TasksButton />
        <ChatButton />
        <Suspense fallback={null}><ChatAlerts /></Suspense>

        {/* Next meeting as a boarding chip (only when Google Calendar is connected) */}
        <FlightChip />

        <ThemeToggle />

        {/* Notification bell */}
        <NotificationBell />

        {/* Your ID card: replaces the avatar menu, drops down on its lanyard */}
        <IdCardDock name={name} role={role} designation={designation} avatarUrl={avatarUrl} canPreview={realIsAdmin} />
      </div>
    </header>
  );
}
