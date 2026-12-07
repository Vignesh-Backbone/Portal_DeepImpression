'use client';

import { use, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useUIStore } from '@/store/useUIStore';
import { AgreementsGate } from '@/components/agreements/access';
import { AgreementEditor } from '@/components/agreements/AgreementEditor';
import type { AgreementData, AgreementStatus } from '@/lib/agreements/types';

interface Full { id: string; clientName: string; status: AgreementStatus; version: number; data: AgreementData; notes: string | null; updatedAt: string }

function Loaded({ id }: { id: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['agreement', id],
    queryFn: async (): Promise<Full> => {
      const res = await fetch(`/api/agreements/${id}`);
      const json = (await res.json().catch(() => ({}))) as { data?: Full; error?: string };
      if (!res.ok || !json.data) throw new Error(json.error ?? 'Could not load the agreement.');
      return json.data;
    },
  });
  if (isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>;
  if (error || !data) return <p className="text-sm text-red-600">{(error as Error)?.message ?? 'Not found'}</p>;
  return <AgreementEditor key={`${data.id}-${data.updatedAt}`} id={data.id} initial={data.data} initialNotes={data.notes ?? ''} status={data.status} version={data.version} />;
}

export default function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Agreement'); }, [setPageTitle]);
  return (
    <div className="mx-auto flex max-w-screen-2xl flex-col gap-5">
      <AgreementsGate><Loaded id={id} /></AgreementsGate>
    </div>
  );
}
