'use client';

import { Suspense, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useUIStore } from '@/store/useUIStore';
import { CasesBoard } from '@/components/cases/CasesBoard';
import { CaseMailCard } from '@/components/cases/CaseMailCard';
import { UnmatchedCases } from '@/components/cases/UnmatchedCases';

function Inner() {
  const sp = useSearchParams();
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Cases'); }, [setPageTitle]);
  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-3 pb-10">
      <p className="text-sm text-gray-600 dark:text-gray-300">Marketplace cases raised for each brand. Each case becomes a task for the brand&apos;s KAM, and every update shows here and on that task. Case IDs in mails copied to info@backboneindia.com are logged automatically.</p>
      <CaseMailCard />
      <UnmatchedCases />
      <CasesBoard focus={sp?.get('case')} />
    </div>
  );
}
export default function CasesPage() { return <Suspense><Inner /></Suspense>; }
