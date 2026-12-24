'use client';

import { Suspense, useEffect } from 'react';
import { useUIStore } from '@/store/useUIStore';
import { AccessGate, useFinanceAccess } from '@/components/finance/AccessGate';
import { FinancePanel } from '@/components/finance/FinancePanel';
import { QuestionsTab } from '@/components/finance/books/QuestionsTab';
import { MyUploads } from '@/components/finance/books/UploadsTab';

export default function FinancePage() {
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Finance'); }, [setPageTitle]);
  // someone outside Finance sees only what they were given: the upload box, and the entries they were asked to explain
  const { data: access } = useFinanceAccess();
  const outside = !!access && !access.finance;
  const upload = outside && !!access.upload, asked = outside && !!access.asked;
  const limited = upload || asked;

  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Finance</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">
          {limited ? (upload ? `Upload the finance documents here${asked ? ', and explain the entries Finance asked you about' : ''}. You see only your own files.` : 'Finance has asked you to explain the entries below. You see only these.') : 'The company books, from the real documents: bank statements, Razorpay salary registers and the Tally Day Book.'}
        </p>
      </div>
      <Suspense fallback={null}>
        {limited ? <div className="space-y-8">{upload && <MyUploads />}{asked && <QuestionsTab />}</div> : <AccessGate module="finance"><FinancePanel /></AccessGate>}
      </Suspense>
    </div>
  );
}
