'use client';

import { useEffect } from 'react';
import { useUIStore } from '@/store/useUIStore';
import { AgreementsGate } from '@/components/agreements/access';
import { AgreementsLibrary } from '@/components/agreements/AgreementsLibrary';

export default function AgreementsPage() {
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Agreements'); }, [setPageTitle]);
  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Client Agreements</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">Consultancy agreements built from the Backbone India and UAE masters. Private to the people on the access list.</p>
      </div>
      <AgreementsGate><AgreementsLibrary /></AgreementsGate>
    </div>
  );
}
