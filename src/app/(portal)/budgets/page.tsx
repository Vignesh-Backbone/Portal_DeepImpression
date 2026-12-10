'use client';

import { Suspense, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useUIStore } from '@/store/useUIStore';
import { BudgetsBoard } from '@/components/budgets/BudgetsBoard';

function Inner() {
  const sp = useSearchParams();
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Ad budgets'); }, [setPageTitle]);
  return (
    <div className="mx-auto flex max-w-screen-lg flex-col gap-3 pb-10">
      <p className="text-sm text-gray-600 dark:text-gray-300">Each brand&apos;s ad budget per platform for the month. Anju gets a reminder on the 1st, and again on the 3rd and 5th for brands still missing. The weekly reports and dashboards use these figures for pacing.</p>
      <BudgetsBoard initialMonth={sp?.get('month')} />
    </div>
  );
}
export default function BudgetsPage() { return <Suspense><Inner /></Suspense>; }
