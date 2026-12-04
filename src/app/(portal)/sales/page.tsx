'use client';

import { Suspense, useEffect } from 'react';
import { useUIStore } from '@/store/useUIStore';
import { AccessGate } from '@/components/finance/AccessGate';
import { SalesBoard } from '@/components/finance/SalesBoard';

export default function SalesPage() {
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Sales Funnel'); }, [setPageTitle]);

  return (
    <div className="mx-auto flex max-w-screen-2xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Sales Funnel</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">Track every lead from first contact to a won client.</p>
      </div>
      <Suspense fallback={null}>
        <AccessGate module="sales"><SalesBoard /></AccessGate>
      </Suspense>
    </div>
  );
}
