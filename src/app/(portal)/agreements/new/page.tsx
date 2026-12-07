'use client';

import { useEffect, useState } from 'react';
import { useUIStore } from '@/store/useUIStore';
import { AgreementsGate } from '@/components/agreements/access';
import { AgreementEditor, blankIndia } from '@/components/agreements/AgreementEditor';

export default function NewAgreementPage() {
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('New agreement'); }, [setPageTitle]);
  const [initial] = useState(blankIndia);
  return (
    <div className="mx-auto flex max-w-screen-2xl flex-col gap-5">
      <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">New agreement</h1>
      <AgreementsGate><AgreementEditor initial={initial} /></AgreementsGate>
    </div>
  );
}
