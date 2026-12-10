'use client';

import { Suspense, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useUIStore } from '@/store/useUIStore';
import { CasesBoard } from '@/components/cases/CasesBoard';

function Inner() {
  const sp = useSearchParams();
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Cases'); }, [setPageTitle]);
  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-3 pb-10">
      <p className="text-sm text-gray-600 dark:text-violet-200/70">Marketplace cases raised for each brand. Each case becomes a task for the brand&apos;s KAM, and every update shows here and on that task.</p>
      <CasesBoard focus={sp?.get('case')} />
    </div>
  );
}
export default function CasesPage() { return <Suspense><Inner /></Suspense>; }
