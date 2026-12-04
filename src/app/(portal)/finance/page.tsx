'use client';

import { Suspense, useEffect } from 'react';
import { useUIStore } from '@/store/useUIStore';
import { AccessGate } from '@/components/finance/AccessGate';
import { FinancePanel } from '@/components/finance/FinancePanel';

export default function FinancePage() {
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Finance'); }, [setPageTitle]);

  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Finance</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">The company books: money in, money out, and regular payments. Every record is saved on Google Drive.</p>
      </div>
      <Suspense fallback={null}>
        <AccessGate module="finance"><FinancePanel /></AccessGate>
      </Suspense>
    </div>
  );
}
