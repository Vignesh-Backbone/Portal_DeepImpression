'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { User, Shield, Bell, Palette, Building2, Plug, Bot, Plane } from 'lucide-react';
import { CalendarCard } from '@/components/settings/CalendarCard';
import { FathomCard } from '@/components/settings/FathomCard';
import { ConnectLLMTab } from '@/components/settings/ConnectLLMTab';
import { PageHeader } from '@/components/layout/PageHeader';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import { ProfileTab } from '@/components/settings/tabs/ProfileTab';
import { SecurityTab } from '@/components/settings/tabs/SecurityTab';
import { NotificationsTab } from '@/components/settings/tabs/NotificationsTab';
import { AppearanceTab } from '@/components/settings/tabs/AppearanceTab';
import { CompanyTab } from '@/components/settings/tabs/CompanyTab';
import { IntegrationsTab } from '@/components/settings/tabs/IntegrationsTab';
import { IC } from '@/components/settings/tabs/shared';

// ── Types ─────────────────────────────────────────────────────────────────────

type SettingsTab = 'profile' | 'security' | 'notifications' | 'appearance' | 'calendar' | 'company' | 'integrations' | 'connectLLM';

// ── Main Settings page ────────────────────────────────────────────────────────

const NAV_ITEMS: { id: SettingsTab; label: string; icon: React.ElementType; adminOnly?: boolean }[] = [
  { id: 'profile',       label: 'Profile',            icon: User },
  { id: 'security',      label: 'Account & Security', icon: Shield },
  { id: 'notifications', label: 'Notifications',      icon: Bell },
  { id: 'appearance',    label: 'Appearance',          icon: Palette },
  { id: 'calendar',      label: 'Calendar & meetings',            icon: Plane },
  { id: 'connectLLM',    label: 'Connect your AI',    icon: Bot },
  { id: 'company',       label: 'Company Settings',   icon: Building2, adminOnly: true },
  { id: 'integrations',  label: 'Integrations',       icon: Plug,      adminOnly: true },
];

function SettingsInner() {
  const { isAdmin } = useAuth();
  const searchParams = useSearchParams();
  const tabFromUrl = searchParams?.get('tab') as SettingsTab | null;
  const [activeTab, setActiveTab] = useState<SettingsTab>(tabFromUrl ?? 'profile');

  const visibleNav = NAV_ITEMS.filter((n) => !n.adminOnly || isAdmin);

  return (
    <div className="max-w-5xl mx-auto pb-10">
      <PageHeader title="Settings" description="Manage your account and company preferences." />

      <div className="flex gap-6">
        {/* Left sub-nav */}
        <nav className="hidden sm:flex flex-col gap-0.5 w-48 shrink-0">
          {visibleNav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={cn(
                'flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 text-left w-full',
                activeTab === id
                  ? 'bg-brand-light text-brand dark:bg-violet-900/30 dark:text-violet-300'
                  : 'text-gray-600 dark:text-violet-300/55 hover:bg-gray-100 dark:hover:bg-surface-dark-3 hover:text-gray-900 dark:hover:text-white',
              )}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {label}
            </button>
          ))}
        </nav>

        {/* Mobile tab select */}
        <div className="sm:hidden w-full mb-4">
          <select
            value={activeTab}
            onChange={(e) => setActiveTab(e.target.value as SettingsTab)}
            className={IC}
          >
            {visibleNav.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6">
          {activeTab === 'profile'       && <ProfileTab />}
          {activeTab === 'security'      && <SecurityTab />}
          {activeTab === 'notifications' && <NotificationsTab />}
          {activeTab === 'appearance'    && <AppearanceTab />}
          {activeTab === 'calendar'      && <div className="space-y-10"><CalendarCard /><FathomCard /></div>}
          {activeTab === 'connectLLM'    && <ConnectLLMTab />}
          {activeTab === 'company'       && isAdmin && <CompanyTab />}
          {activeTab === 'integrations'  && isAdmin && <IntegrationsTab />}
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsInner />
    </Suspense>
  );
}
