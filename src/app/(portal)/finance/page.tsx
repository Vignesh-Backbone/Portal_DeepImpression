'use client';

import { Suspense, useEffect } from 'react';
import { useUIStore } from '@/store/useUIStore';
import { AccessGate, useFinanceAccess } from '@/components/finance/AccessGate';
import { FinancePanel } from '@/components/finance/FinancePanel';
import { QuestionsTab } from '@/components/finance/books/QuestionsTab';

export default function FinancePage() {
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Finance'); }, [setPageTitle]);
  // someone outside Finance who was asked to explain an entry sees those questions, and nothing else
  const { data: access } = useFinanceAccess();
  const askedOnly = !!access && !access.finance && !!access.asked;

  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Finance</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">
          {askedOnly ? 'Finance has asked you to explain the entries below. You see only these.' : 'The company books, from the real documents: bank statements, Razorpay salary registers and the Tally Day Book.'}
        </p>
      </div>
      <Suspense fallback={null}>
        {askedOnly ? <QuestionsTab /> : <AccessGate module="finance"><FinancePanel /></AccessGate>}
      </Suspense>
    </div>
  );
}
