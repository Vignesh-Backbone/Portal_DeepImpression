'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, MessageCircleQuestion } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { financeFetch } from '@/hooks/useFinance';
import { BTN, BTN_GHOST, Field, INPUT, Modal } from '@/components/finance/ui';
import { SELECT } from './useBooks';

export interface QNote { byId: string; by: string; at: string; text: string }
export interface Question { id: string; about: string; key: string; title: string; detail: string | null; status: 'OPEN' | 'ANSWERED' | 'CLOSED'; askedById: string; askedBy: string; toId: string; to: string; thread: QNote[]; at: string; updatedAt: string }
export interface QuestionsData { me: string; finance: boolean; queries: Question[]; people: { id: string; name: string; designation: string | null; finance: boolean }[] }
export interface Subject { about: 'BANK' | 'DUE' | 'OTHER'; key: string; title: string; detail?: string; question?: string }

export function useQuestions() {
  return useQuery({ queryKey: ['fin-questions'], queryFn: () => financeFetch<QuestionsData>('/api/finance/queries') });
}

export function useQuestionAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ method, body }: { method: 'POST' | 'PATCH'; body: unknown; ok?: string }) =>
      financeFetch<Record<string, unknown>>('/api/finance/queries', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    onSuccess: async (_d, v) => { if (v.ok) toast.success(v.ok); await Promise.all([qc.invalidateQueries({ queryKey: ['fin-questions'] }), qc.invalidateQueries({ queryKey: ['finance-access'] })]); },
    onError: (e: Error) => toast.error(e.message),
  });
}

const LAST = 'finance-ask-last';

export function AskModal({ subject, onClose }: { subject: Subject; onClose: () => void }) {
  const { data } = useQuestions();
  const act = useQuestionAction();
  const [toId, setToId] = useState(() => (typeof window === 'undefined' ? '' : window.localStorage.getItem(LAST) ?? ''));
  const [question, setQuestion] = useState(subject.question ?? '');
  const people = data?.people ?? [];
  const to = people.find((p) => p.id === toId);

  return (
    <Modal title="Ask about this entry" onClose={onClose} footer={<>
      <button className={BTN_GHOST} onClick={onClose}>Cancel</button>
      <button className={BTN} disabled={act.isPending || !to || question.trim().length < 5} onClick={() => { window.localStorage.setItem(LAST, toId); act.mutate({ method: 'POST', body: { ...subject, question, toId }, ok: `Sent to ${to?.name}` }, { onSuccess: onClose }); }}>
        {act.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Send
      </button>
    </>}>
      <div className="space-y-4">
        <div className="rounded-lg bg-gray-50 p-3 text-sm dark:bg-white/5">
          <p className="font-medium text-gray-900 dark:text-white">{subject.title}</p>
          {subject.detail && <p className="mt-0.5 break-all text-xs text-gray-500 dark:text-violet-300/55">{subject.detail}</p>}
        </div>
        <Field label="Who should explain it" hint={to && !to.finance ? `${to.name} is not on the Finance list: they will see this entry and your question only, nothing else of Finance.` : undefined}>
          <select className={cn(SELECT, 'w-full')} value={toId} onChange={(e) => setToId(e.target.value)}>
            <option value="">Choose a person</option>
            <optgroup label="Finance people">{people.filter((p) => p.finance).map((p) => <option key={p.id} value={p.id}>{p.name}{p.designation ? ` · ${p.designation}` : ''}</option>)}</optgroup>
            <optgroup label="Everyone else">{people.filter((p) => !p.finance).map((p) => <option key={p.id} value={p.id}>{p.name}{p.designation ? ` · ${p.designation}` : ''}</option>)}</optgroup>
          </select>
        </Field>
        <Field label="Your question">
          <textarea className={cn(INPUT, 'min-h-[110px]')} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="What needs explaining?" />
        </Field>
      </div>
    </Modal>
  );
}

/** The small button beside an entry. Amber while a question on it waits, green once answered. */
export function AskButton({ subject, questions, onOpen, label }: { subject: Subject; questions: Question[]; onOpen?: (q: Question) => void; label?: string }) {
  const [asking, setAsking] = useState(false);
  const mine = questions.filter((q) => q.key === subject.key && q.status !== 'CLOSED');
  const waiting = mine.find((q) => q.status === 'OPEN'), answered = mine.find((q) => q.status === 'ANSWERED');
  const existing = waiting ?? answered;
  const text = waiting ? `Waiting for ${waiting.to}` : answered ? `${answered.to} answered` : label ?? 'Ask';
  return (
    <>
      <button
        className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium', waiting ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' : answered ? 'bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300' : 'text-gray-400 hover:bg-gray-100 hover:text-brand dark:hover:bg-white/10')}
        title={existing ? 'Open the question' : 'Ask someone to explain this entry'}
        onClick={(e) => { e.stopPropagation(); if (existing && onOpen) onOpen(existing); else setAsking(true); }}
      >
        <MessageCircleQuestion className="h-3.5 w-3.5" />{(existing || label) && <span>{text}</span>}
      </button>
      {asking && <AskModal subject={subject} onClose={() => setAsking(false)} />}
    </>
  );
}
