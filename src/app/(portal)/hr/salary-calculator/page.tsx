'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Copy, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useUIStore } from '@/store/useUIStore';
import { CTC_RULES, ctcRows, splitCtc } from '@/lib/ctc';
import { cn } from '@/lib/utils';

const inr = (v: number) => `${v < 0 ? '−' : ''}₹${Math.abs(v).toLocaleString('en-IN')}`;
const digits = (v: string) => Number(v.replace(/[^\d.]/g, '')) || 0;
const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';
const label = 'mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';

function Money({ id, text, value, onChange, hint }: { id: string; text: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <div>
      <label htmlFor={id} className={label}>{text}</label>
      <input id={id} inputMode="numeric" className={input} placeholder="0" value={value}
        onChange={(e) => { const n = e.target.value.replace(/[^\d]/g, ''); onChange(n ? Number(n).toLocaleString('en-IN') : ''); }} />
      {hint ? <p className="mt-1 text-xs text-gray-500 dark:text-violet-300/55">{hint}</p> : null}
    </div>
  );
}

/** HR: type an annual CTC and get the whole salary structure, yearly and monthly. Admins only. */
export default function SalaryCalculatorPage() {
  const { isAdmin } = useAuth();
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Salary calculator'); }, [setPageTitle]);
  const [name, setName] = useState('');
  const [ctc, setCtc] = useState('');
  const [variable, setVariable] = useState('');
  const [tax, setTax] = useState('');

  const split = useMemo(() => splitCtc(digits(ctc), digits(variable), digits(tax)), [ctc, variable, tax]);
  const rows = useMemo(() => ctcRows(split), [split]);
  const tooMuchVariable = digits(variable) > digits(ctc) && digits(ctc) > 0;

  if (!isAdmin) {
    return (
      <div className="mx-auto mt-10 max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center dark:border-violet-900/40 dark:bg-surface-dark-2">
        <Lock className="mx-auto h-8 w-8 text-gray-400" />
        <p className="mt-3 text-sm text-gray-600 dark:text-violet-200/70">The salary calculator is for HR and admins.</p>
      </div>
    );
  }

  const copy = async () => {
    const text = [name.trim() ? `Salary structure: ${name.trim()}` : 'Salary structure', ['Component', 'Annual (₹)', 'Monthly (₹)'].join('\t'), ...rows.map((r) => [r.label, r.annual, r.monthly].join('\t'))].join('\n');
    try { await navigator.clipboard.writeText(text); toast.success('Copied. Paste it into Excel, Sheets or a letter.'); } catch { toast.error('Could not copy. Select the table and copy it by hand.'); }
  };

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <div>
        <Link href="/hr" className="inline-flex items-center gap-1 text-sm text-brand hover:underline"><ArrowLeft className="h-4 w-4" /> HR</Link>
        <h1 className="mt-1 text-2xl font-semibold text-gray-900 dark:text-white">Salary calculator</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">Enter the annual CTC. The split follows Backbone&apos;s salary structure sheet (PF wage ceiling ₹{CTC_RULES.pfCeiling.toLocaleString('en-IN')} a month).</p>
      </div>

      <div className="grid grid-cols-1 gap-4 rounded-xl border border-gray-200 bg-white p-4 dark:border-violet-900/40 dark:bg-surface-dark-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="who" className={label}>Employee or candidate (optional)</label>
          <input id="who" className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
        </div>
        <Money id="ctc" text="Annual CTC (₹)" value={ctc} onChange={setCtc} hint="The whole yearly package, variable pay included." />
        <Money id="var" text="Of which variable pay (₹ a year)" value={variable} onChange={setVariable} hint="Leave empty if there is none." />
        <Money id="tax" text="Income tax / TDS (₹ a year)" value={tax} onChange={setTax} hint="Optional. Only changes the take-home line." />
      </div>

      {tooMuchVariable ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-300">Variable pay cannot be more than the CTC.</p> : null}
      {split.ctc > 0 && !split.ok ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">This CTC is too small for the structure: nothing is left for the special allowance. Check the figures.</p> : null}

      {split.ctc > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
            <p className="text-sm font-semibold text-gray-900 dark:text-white">{name.trim() ? `Salary structure: ${name.trim()}` : 'Salary structure'}</p>
            <button onClick={copy} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-violet-100 dark:hover:bg-white/5"><Copy className="h-4 w-4" /> Copy table</button>
          </div>
          <table className="mt-2 w-full">
            <thead><tr>{['Component', 'Annual', 'Monthly'].map((h, i) => <th key={h} className={cn('px-4 py-2 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55', i ? 'text-right' : 'text-left')}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-100 dark:divide-white/5">
              {rows.map((r) => (
                <tr key={r.key} className={cn(r.total && 'bg-gray-50 font-semibold dark:bg-white/5', r.key === 'takeHome' && 'text-emerald-700 dark:text-emerald-300')}>
                  <td className="px-4 py-2 text-sm text-gray-800 dark:text-violet-100">{r.label}{r.note ? <span className="ml-2 text-xs font-normal text-gray-500 dark:text-violet-300/55">{r.note}</span> : null}</td>
                  <td className="px-4 py-2 text-right text-sm tabular-nums text-gray-900 dark:text-white">{inr(r.annual)}</td>
                  <td className="px-4 py-2 text-right text-sm tabular-nums text-gray-900 dark:text-white">{inr(r.monthly)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500 dark:border-white/10 dark:text-violet-300/55">Type the annual CTC to see the split.</div>}

      <p className="text-xs text-gray-500 dark:text-violet-300/55">
        Basic is half of the fixed CTC and HRA half of Basic. EPF is {CTC_RULES.pfRate * 100}% of monthly Basic on at most ₹{CTC_RULES.pfCeiling.toLocaleString('en-IN')}. Gratuity is {(CTC_RULES.gratuityRate * 100).toFixed(2)}% of Basic.
        Professional tax is ₹{(CTC_RULES.professionalTax / 12).toLocaleString('en-IN')} a month. Special allowance is the balance. Amounts are rounded to the rupee. Nothing typed here is saved.
      </p>
    </div>
  );
}
