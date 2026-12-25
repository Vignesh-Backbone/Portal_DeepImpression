import { Beebi } from '@/components/beebi/Beebi';
import { GlobalTaskPanel } from '@/components/tasks/GlobalTaskPanel';
import { SessionProvider }         from '@/components/providers/SessionProvider';
import { QueryProvider }           from '@/components/providers/QueryProvider';
import { ThemeInitializer }        from '@/components/providers/ThemeInitializer';
import { CompanySettingsLoader }   from '@/components/providers/CompanySettingsLoader';
import { Sidebar }                 from '@/components/layout/Sidebar';
import { TopHeader }               from '@/components/layout/TopHeader';
import { MobileTabBar }            from '@/components/layout/MobileTabBar';
import { PageTransition }          from '@/components/shared/PageTransition';
import { ViewAsBanner, ViewAsInitializer, ViewAsPicker } from '@/components/layout/ViewAsBanner';
import { StagingBanner }           from '@/components/layout/StagingBanner';
import { ActivityTracker }         from '@/components/attendance/ActivityTracker';
import { Snowfall }                from '@/components/fun/Snowfall';
import { SpotlightStrip }          from '@/components/layout/SpotlightStrip';

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <QueryProvider>
        <ThemeInitializer />
        <CompanySettingsLoader />
        <ViewAsInitializer />
        <ViewAsPicker />
        <div className="flex h-screen overflow-hidden bg-zinc-100 dark:bg-canvas-dark">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden lg:py-2 lg:pr-2">
            <StagingBanner />
            <ViewAsBanner />
            {/* The page lives in a rounded panel beside the sidebar (the "inset" layout) */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white dark:bg-surface-dark lg:rounded-2xl lg:border lg:border-black/10 lg:shadow-sm dark:lg:border-white/10">
              <TopHeader />
              <main className="custom-scrollbar flex-1 overflow-y-auto px-4 py-5 pb-20 sm:px-6 lg:px-8 lg:py-7 lg:pb-8">
                {/* What is coming up, as one line on the main pages other than Home */}
                <SpotlightStrip />
                <PageTransition>
                  {children}
                </PageTransition>
              </main>
            </div>
          </div>
        </div>
        <MobileTabBar />
        <GlobalTaskPanel />
        <ActivityTracker />
        <Beebi />
        <Snowfall />
      </QueryProvider>
    </SessionProvider>
  );
}
