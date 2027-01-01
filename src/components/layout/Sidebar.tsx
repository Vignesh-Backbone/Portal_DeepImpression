'use client';

import { useSession } from 'next-auth/react';
import { motion, AnimatePresence } from 'framer-motion';
import { NotebookPen, Siren } from 'lucide-react';
import { ESCALATION_LEAD_ID } from '@/lib/taskEscalation';
import { seesTeamTasks } from '@/lib/seesAll';
import { X, BadgeCheck, CalendarRange, ChevronsUpDown, Settings, Filter, Wallet, FileSignature, Warehouse, Target, Trophy, Crown, LifeBuoy, type LucideIcon, Activity, Eye, ShoppingCart, Truck, Scale } from 'lucide-react';
import {
  LayoutDashboard,
  CalendarDays,
  Umbrella,
  CheckSquare,
  Users,
  Megaphone,
  ClipboardCheck,
  UsersRound,
  IndianRupee,
  FileText,
  FileBarChart2,
  Building2,
  PartyPopper,
  Cake,
  KeyRound,
} from 'lucide-react';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn, getInitials } from '@/lib/utils';
import { useUIStore } from '@/store/useUIStore';
import { useAuth } from '@/hooks/useAuth';
import { SidebarItem, isActivePath } from './SidebarItem';
import { useAgreementsAccess } from '@/components/agreements/access';
import { useFinanceAccess } from '@/components/finance/AccessGate';

// ── Nav structure ─────────────────────────────────────────────────────────────

interface NavItem { label: string; href: string; icon: LucideIcon; exact?: boolean; newTab?: boolean; module?: 'sales' | 'finance' | 'agreements' | 'activity' }
interface NavGroup { key: string; label: string; items: NavItem[]; adminOnly?: boolean }

const NAV_GROUPS: NavGroup[] = [
  { key: 'MAIN', label: 'Overview', items: [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { label: 'Task Board', href: '/tasks', icon: CheckSquare, exact: true },
    // Admins and Arun see everyone ranked; everyone else sees their own numbers (enforced in /api/tasks/scoreboard)
    { label: 'Task Scoreboard', href: '/tasks/scoreboard', icon: Trophy },
    { label: 'Star of the Month', href: '/star', icon: Crown },
  ] },
  { key: 'TIME', label: 'Time & Attendance', items: [
    { label: 'My Time',  href: '/attendance',        icon: CalendarDays, exact: true },
    { label: 'Time Off', href: '/attendance/leaves', icon: Umbrella },
    { label: 'Holidays', href: '/holidays',          icon: PartyPopper },
    { label: 'Payslips', href: '/payslips',          icon: FileText },
  ] },
  { key: 'CLIENTS', label: 'Clients', items: [
    { label: 'Client Directory', href: '/clients', icon: Building2 },
    { label: 'Cases', href: '/cases', icon: LifeBuoy },
    { label: 'Meetings (MOM)', href: '/meetings', icon: NotebookPen },
    { label: 'Client approvals', href: '/client-approvals', icon: BadgeCheck },
    { label: 'Ad budgets', href: '/budgets', icon: Wallet },
    { label: 'Passwords', href: '/vault', icon: KeyRound },
  ] },
  { key: 'PEOPLE', label: 'People', items: [
    { label: 'People Directory', href: '/hr', icon: Users },
  ] },
  { key: 'COMM', label: 'Communication', items: [
    { label: 'Announcements', href: '/communication', icon: Megaphone },
  ] },
  // Sales Funnel: admins, and anyone an admin gave it to. Finance: only the owner and the people he named (see /api/finance/access)
  { key: 'BUSINESS', label: 'Business', items: [
    { label: 'Sales Funnel', href: '/sales',   icon: Filter, module: 'sales' },
    { label: 'Finance',      href: '/finance', icon: Wallet, module: 'finance' },
    // Only the people on the Agreements list (not every admin), see src/lib/agreements/access.ts
    { label: 'Agreements',   href: '/agreements', icon: FileSignature, module: 'agreements' },
    // Only the people given the "activity" module (not every admin), see src/lib/activity/heat.ts
    { label: 'Team Activity', href: '/attendance/team/activity', icon: Activity, module: 'activity' },
  ] },
  { key: 'ADMIN', label: 'Admin', adminOnly: true, items: [
    { label: 'Approvals', href: '/approvals',        icon: ClipboardCheck },
    { label: 'Birthdays', href: '/birthdays',        icon: Cake },
    { label: 'Team Time', href: '/attendance/team',  icon: UsersRound },
    { label: 'Payroll',   href: '/payroll/admin',    icon: IndianRupee },
    { label: 'Reports',   href: '/reports',          icon: FileBarChart2 },
    { label: 'Amazon Ads', href: '/amazon-ads/accounts', icon: ShoppingCart },
    { label: 'Amazon Seller', href: '/amazon-ads/seller', icon: ShoppingCart },
    { label: 'Amazon P&L', href: '/amazon-ads/pnl', icon: ShoppingCart },
  ] },
];

// ── Pieces shared by the desktop sidebar and the mobile drawer ────────────────

function Brand({ collapsed }: { collapsed: boolean }) {
  const { companyName, companyLogoUrl } = useUIStore();
  return (
    <div className={cn('flex items-center gap-3 rounded-xl p-2', collapsed ? 'justify-center' : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]')}>
      {companyLogoUrl ? (
        <img src={companyLogoUrl} alt={companyName} className="size-9 shrink-0 rounded-lg bg-white object-contain p-0.5" />
      ) : (
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand to-violet-700 text-sm font-semibold text-white shadow-sm">
          {companyName.charAt(0).toUpperCase()}
        </div>
      )}
      {!collapsed && (
        <>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-semibold text-zinc-950 dark:text-white">{companyName}</p>
            <p className="truncate text-xs text-zinc-500">Desk</p>
          </div>
          <ChevronsUpDown className="size-4 shrink-0 text-zinc-400" />
        </>
      )}
    </div>
  );
}

function UserCard({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { user } = useAuth();
  const name = (user?.name as string | undefined) ?? 'User';
  const avatarUrl = user?.avatarUrl as string | null | undefined;
  const subtitle = (user?.designation as string | null | undefined) ?? (user?.role as string | undefined)?.toLowerCase() ?? 'employee';
  const pathname = usePathname();
  const active = isActivePath(pathname, '/profile');

  return (
    <Link
      href="/profile"
      onClick={onNavigate}
      title={collapsed ? name : undefined}
      className={cn(
        'flex items-center gap-3 rounded-xl border p-2 transition-colors duration-150',
        active ? 'border-brand/40 bg-brand/5' : 'border-black/10 hover:bg-black/[0.04] dark:border-white/10 dark:hover:bg-white/[0.05]',
        collapsed && 'justify-center border-transparent p-1.5',
      )}
    >
      <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-brand/20 bg-brand-light text-xs font-semibold text-brand">
        {avatarUrl ? <img src={avatarUrl} alt={name} className="size-full object-cover" /> : getInitials(name)}
      </div>
      {!collapsed && (
        <>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-medium text-zinc-950 dark:text-white">{name}</p>
            <p className="truncate text-xs capitalize text-zinc-500">{subtitle}</p>
          </div>
          <ChevronsUpDown className="size-4 shrink-0 text-zinc-400" />
        </>
      )}
    </Link>
  );
}

function NavList({ groups, collapsed, onNavigate }: { groups: NavGroup[]; collapsed: boolean; onNavigate?: () => void }) {
  return (
    <nav className="custom-scrollbar flex-1 overflow-y-auto px-2 py-3">
      {groups.map((group) => (
        <div key={group.key} className="mb-4">
          {!collapsed
            ? <p className="mb-1 px-3 text-xs font-medium text-zinc-500">{group.label}</p>
            : <div className="mx-3 mb-2 h-px bg-black/10 dark:bg-white/10" />}
          <div className="flex flex-col gap-0.5">
            {group.items.map((item) => (
              <SidebarItem key={item.href} {...item} collapsed={collapsed} onClick={onNavigate} />
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

export function Sidebar() {
  const { data: session } = useSession();
  // The effective user: while an Admin previews the portal as someone, this is that person.
  const { isAdmin, user } = useAuth();
  const { sidebarOpen, mobileMenuOpen, setMobileMenuOpen } = useUIStore();
  const [hasEmployeeReports, setHasEmployeeReports] = useState(false);
  const [hasCommandCentre, setHasCommandCentre] = useState(false);
  const [hasWms, setHasWms] = useState(false);
  const [hasNonClient, setHasNonClient] = useState(false);
  const [hasReco, setHasReco] = useState(false);

  // "Non-client dashboards" (HAMMER, Bharat Roots): asked of the server, so it shows only for the people who have a brand there
  const userId = session?.user?.id;
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetch('/api/brand-dashboard').then((r) => r.json()).then((j) => { if (!cancelled) { setHasNonClient(!!j.section); setHasReco(!!j.reco); } }).catch(() => { /* silent */ });
    return () => { cancelled = true; };
  }, [userId]);

  useEffect(() => {
    if (isAdmin || !session?.user) return;
    let cancelled = false;
    // KAMs and the Operations team get the Command Centre too (a KAM sees only their own brands)
    fetch('/api/command-centre/access')
      .then((r) => r.json())
      .then((j) => { if (!cancelled && j.data?.allowed) setHasCommandCentre(true); })
      .catch(() => { /* silent */ });
    // the Operations and Warehousing teams get the Warehouse section
    fetch('/api/wms/access')
      .then((r) => r.json())
      .then((j) => { if (!cancelled && j.data?.allowed) setHasWms(true); })
      .catch(() => { /* silent */ });
    fetch('/api/reports/mine')
      .then((r) => r.json())
      .then((j) => { if (!cancelled && j.data?.count > 0) setHasEmployeeReports(true); })
      .catch(() => { /* silent */ });
    return () => { cancelled = true; };
  }, [isAdmin, session]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const moduleAccess = (((session?.user as any)?.moduleAccess ?? []) as string[]);
  const { data: agreements } = useAgreementsAccess();
  const { data: finance } = useFinanceAccess();
  const groups = NAV_GROUPS
    .filter((g) => !g.adminOnly || isAdmin)
    // Items tied to a module show only for the people that module allows
    .map((g) => ({ ...g, items: g.items.filter((i) => (i.module === 'agreements' ? !!agreements?.allowed : i.module === 'finance' ? !!finance?.finance || !!finance?.asked || !!finance?.upload : i.module === 'activity' ? moduleAccess.includes('activity') : !i.module || isAdmin || (i.module === 'sales' && moduleAccess.includes('sales')))) }))
    .filter((g) => g.items.length > 0)
    // The work pages sit at the top for everyone who has them: Dashboard, Task Board, My Brands (which holds what was the Command Centre), Warehouse
    .map((g) => (g.key === 'MAIN'
      ? { ...g, items: [
          // Everyone's tasks, apart from their own board: Vineeth, Arun, Anju and Waseem
          ...g.items.flatMap((i) => (i.href === '/tasks' && seesTeamTasks(user) ? [i, { label: 'Team Tasks', href: '/tasks/team', icon: Users }] : [i])),
          ...(isAdmin || hasCommandCentre ? [{ label: 'My Brands', href: '/my-brands', icon: Target }, { label: 'Planning', href: '/planning', icon: CalendarRange }, { label: 'Prices and P&L', href: '/price-master', icon: IndianRupee }, { label: 'Client dashboards', href: '/client-dashboards', icon: Eye }] : []),
          // dashboards-only brands; a private one (HAMMER) is listed there only for the people it names
          ...(hasNonClient ? [{ label: 'Non-client dashboards', href: '/non-client-dashboards', icon: Eye }] : []),
          // account reconciliations with the platforms, HAMMER's only for its own people
          ...(hasReco ? [{ label: 'Reconciliations', href: '/reconciliations', icon: Scale }] : []),
          ...(isAdmin || hasWms ? [{ label: 'Warehouse', href: '/wms', icon: Warehouse }] : []),
          // Retail partner POs (RK World): the same people as the warehouse (admins and Operations)
          ...(isAdmin || hasWms ? [{ label: 'Retail', href: '/retail', icon: Truck }] : []),
          // Flipkart and Blinkit POs have no entry here: they are the "Marketplace POs" tab on the client's own page (PO_CLIENT_IDS)
          ...(isAdmin || session?.user?.id === ESCALATION_LEAD_ID ? [{ label: 'Escalations', href: '/tasks/escalations', icon: Siren }] : []),
          ...(!isAdmin && hasEmployeeReports ? [{ label: 'Reports', href: '/reports', icon: FileBarChart2 }] : []),
        ] }
      : g));
  // Settings sits at the bottom for everyone
  const settings: NavGroup = { key: 'SETTINGS', label: 'Settings', items: [{ label: 'Settings', href: '/settings', icon: Settings }] };
  const all = [...groups, settings];

  return (
    <>
      {/* Desktop */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarOpen ? '16rem' : '4.5rem' }}
        transition={{ duration: 0.2, ease: 'easeInOut' }}
        className="z-20 hidden h-screen shrink-0 flex-col overflow-hidden lg:flex"
      >
        <div className="px-2 pt-3"><Brand collapsed={!sidebarOpen} /></div>
        <NavList groups={all} collapsed={!sidebarOpen} />
        <div className="px-2 pb-3"><UserCard collapsed={!sidebarOpen} /></div>
      </motion.aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div
              key="overlay"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 z-40 bg-black/50 lg:hidden"
            />
            <motion.aside
              key="drawer"
              initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }}
              transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
              className="fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-black/10 bg-white dark:border-white/10 dark:bg-canvas-dark lg:hidden"
            >
              <div className="flex items-center justify-between px-2 pt-3">
                <Brand collapsed={false} />
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close menu"
                  className="mr-1 rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <X className="size-5" />
                </button>
              </div>
              <NavList groups={all} collapsed={false} onNavigate={() => setMobileMenuOpen(false)} />
              <div className="px-2 pb-3"><UserCard collapsed={false} onNavigate={() => setMobileMenuOpen(false)} /></div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
