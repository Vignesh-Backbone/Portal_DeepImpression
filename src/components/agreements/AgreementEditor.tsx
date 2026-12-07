'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileDown, FileText, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { BTN, BTN_GHOST, Field, INPUT } from '@/components/finance/ui';
import { cn } from '@/lib/utils';
import {
  agreementDataSchema, BASES, LEVEL_LABEL, LEVELS, UAE_DEFAULT_SCOPE,
  type AgreementData, type AgreementStatus, type IndiaData, type Platform, type UaeData,
} from '@/lib/agreements/types';
import { buildAgreement, leftovers, listLabel, type Block } from '@/lib/agreements/text';
import { StatusPill } from './AgreementsLibrary';

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

const emptyClient = { legalName: '', address: '', registration: '', signatoryName: '', signatoryDesignation: '', phone: '', email: '', brand: '', business: '', invoiceEntity: '' };

export function blankIndia(): IndiaData {
  return {
    country: 'IN', agreementDate: today(), commencementDate: today(), paymentDays: 10, client: { ...emptyClient },
    platforms: [{ name: 'Amazon.in', level: 'full', vendor: false, basis: 'Net Sales', floor: null }],
    retainer: [{ period: 'From the commencement date onwards', amount: NaN }], variablePct: 2,
  };
}
export function blankUae(): UaeData {
  return {
    country: 'UAE', agreementDate: today(), commencementDate: today(), paymentDays: 30, client: { ...emptyClient },
    territory: 'the UAE', scope: [...UAE_DEFAULT_SCOPE], retainerInr: NaN, retainerUsd: null, retainerRemarks: 'Including AMS Management', variablePct: 2, variableNote: '',
  };
}

const PRESETS: { label: string; p: Platform }[] = [
  { label: 'Amazon Seller', p: { name: 'Amazon.in', level: 'full', vendor: false, basis: 'Net Sales', floor: null } },
  { label: 'Amazon Vendor - Clicktech', p: { name: 'Amazon.in - Clicktech (Vendor / 1P)', level: 'full', vendor: true, basis: 'Net Invoice Value', floor: null } },
  { label: 'Amazon Vendor - Cocoblu', p: { name: 'Amazon.in - Cocoblu (Vendor / 1P)', level: 'full', vendor: true, basis: 'Net Invoice Value', floor: null } },
  { label: 'Flipkart Marketplace', p: { name: 'Flipkart Marketplace', level: 'full', vendor: false, basis: 'Net Payment Receipts', floor: null } },
  { label: 'Flipkart Minutes (ads)', p: { name: 'Flipkart Minutes', level: 'ads', vendor: false, basis: 'Net Payment Receipts', floor: null } },
  { label: 'Blinkit (ads)', p: { name: 'Blinkit', level: 'ads', vendor: false, basis: 'Net Payment Receipts', floor: null } },
  { label: 'Other', p: { name: '', level: 'full', vendor: false, basis: 'Net Sales', floor: null } },
];

const numIn = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? '' : String(v));
const toNum = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(/,/g, '')));
const toNumOrNull = (s: string) => (s.trim() === '' ? null : Number(s.replace(/,/g, '')));

interface Props {
  id?: string;
  initial: AgreementData;
  initialNotes?: string;
  status?: AgreementStatus;
  version?: number;
}

export function AgreementEditor({ id, initial, initialNotes = '', status, version }: Props) {
  const router = useRouter();
  const qc = useQueryClient();
  const [d, setD] = useState<AgreementData>(initial);
  const [notes, setNotes] = useState(initialNotes);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const locked = status === 'SIGNED';
  const dirty = JSON.stringify(d) !== saved || notes !== initialNotes;

  const check = useMemo(() => {
    const r = agreementDataSchema.safeParse(d);
    if (!r.success) return { blocks: null as Block[] | null, issues: r.error.issues.map((i) => `${labelFor(i.path)}: ${i.message}`) };
    const blocks = buildAgreement(r.data);
    const left = leftovers(blocks);
    return { blocks, issues: left.length ? [`Remove placeholder text: ${left.join(', ')}`] : [] };
  }, [d]);

  const set = (patch: Partial<AgreementData>) => setD((x) => ({ ...x, ...patch }) as AgreementData);
  const setClient = (k: keyof typeof emptyClient, v: string) => setD((x) => ({ ...x, client: { ...x.client, [k]: v } }) as AgreementData);

  async function save() {
    const r = agreementDataSchema.safeParse(d);
    if (!r.success || check.issues.length) { toast.error(check.issues[0] ?? 'Check the form.'); return; }
    setSaving(true);
    try {
      const res = await fetch(id ? `/api/agreements/${id}` : '/api/agreements', {
        method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: r.data, notes }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; data?: { id: string; version: number } };
      if (!res.ok || !json.data) { toast.error(json.error ?? 'Could not save. Please try again.'); return; }
      setSaved(JSON.stringify(d));
      await qc.invalidateQueries({ queryKey: ['agreements'] });
      if (!id) { toast.success('Agreement saved as a draft'); router.replace(`/agreements/${json.data.id}`); return; }
      toast.success(json.data.version !== version ? `Saved as version ${json.data.version}` : 'Saved');
      router.refresh();
      await qc.invalidateQueries({ queryKey: ['agreement', id] });
    } finally { setSaving(false); }
  }

  const switchCountry = (c: 'IN' | 'UAE') => {
    if (c === d.country) return;
    const next = c === 'IN' ? blankIndia() : blankUae();
    setD({ ...next, client: d.client, agreementDate: d.agreementDate, commencementDate: d.commencementDate } as AgreementData);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/agreements" className={BTN_GHOST}><ArrowLeft className="h-4 w-4" /> All agreements</Link>
        {status && <StatusPill s={status} />}
        {version && version > 1 && <span className="text-xs text-gray-400">Version {version}</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          {id && !dirty && <a className={BTN_GHOST} href={`/api/agreements/${id}/download?format=docx`}><FileDown className="h-4 w-4" /> Word</a>}
          {id && !dirty && <a className={BTN_GHOST} href={`/api/agreements/${id}/download?format=pdf`}><FileText className="h-4 w-4" /> PDF</a>}
          {!locked && <button className={BTN} onClick={save} disabled={saving || (!!id && !dirty)}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {id ? 'Save changes' : 'Save draft'}</button>}
        </div>
      </div>
      {locked && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">This agreement is signed, so it can no longer be edited. A fee change after signing goes in a separate dated Annexure: make a new agreement for that.</p>}
      {status === 'SENT' && dirty && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">This agreement was already sent, so saving makes it version {(version ?? 1) + 1}.</p>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5">
          <Section title="Agreement">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Master" hint="India for clients registered in India; UAE for clients outside India (export of services).">
                <div className="flex gap-2">
                  {(['IN', 'UAE'] as const).map((c) => (
                    <button key={c} type="button" disabled={!!id} onClick={() => switchCountry(c)} className={cn(BTN_GHOST, 'flex-1', d.country === c && 'border-brand bg-brand/10 text-brand')}>{c === 'IN' ? 'India' : 'UAE / abroad'}</button>
                  ))}
                </div>
              </Field>
              <Field label="Payment within (days of invoice)"><input className={INPUT} inputMode="numeric" value={numIn(d.paymentDays)} onChange={(e) => set({ paymentDays: toNum(e.target.value) })} /></Field>
              <Field label="Agreement date"><input type="date" className={INPUT} value={d.agreementDate} onChange={(e) => set({ agreementDate: e.target.value })} /></Field>
              <Field label="Services start on"><input type="date" className={INPUT} value={d.commencementDate} onChange={(e) => set({ commencementDate: e.target.value })} /></Field>
            </div>
          </Section>

          <Section title="Client">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Company legal name"><input className={INPUT} value={d.client.legalName} onChange={(e) => setClient('legalName', e.target.value)} /></Field>
              <Field label="Brand"><input className={INPUT} value={d.client.brand} onChange={(e) => setClient('brand', e.target.value)} /></Field>
              <div className="sm:col-span-2"><Field label={d.country === 'IN' ? 'Registered address with pincode' : 'Registered address'}><textarea rows={2} className={INPUT} value={d.client.address} onChange={(e) => setClient('address', e.target.value)} /></Field></div>
              <Field label={d.country === 'IN' ? 'PAN' : 'Place of incorporation'}><input className={INPUT} value={d.client.registration} onChange={(e) => setClient('registration', e.target.value)} placeholder={d.country === 'IN' ? 'ABCDE1234F' : 'Dubai, UAE'} /></Field>
              <Field label="Invoices billed to"><input className={INPUT} value={d.client.invoiceEntity} onChange={(e) => setClient('invoiceEntity', e.target.value)} /></Field>
              <div className="sm:col-span-2">
                <Field label="What the company sells" hint={d.country === 'IN' ? 'Reads: "engaged in the business of selling ___ products online and offline".' : 'Reads: "engaged in the business of ___".'}>
                  <input className={INPUT} value={d.client.business} onChange={(e) => setClient('business', e.target.value)} placeholder={d.country === 'IN' ? 'packaged food' : 'consumer electronics'} />
                </Field>
              </div>
              <Field label="Signatory name"><input className={INPUT} value={d.client.signatoryName} onChange={(e) => setClient('signatoryName', e.target.value)} /></Field>
              <Field label="Signatory designation"><input className={INPUT} value={d.client.signatoryDesignation} onChange={(e) => setClient('signatoryDesignation', e.target.value)} /></Field>
              <Field label="Notice contact number"><input className={INPUT} value={d.client.phone} onChange={(e) => setClient('phone', e.target.value)} /></Field>
              <Field label="Notice email"><input type="email" className={INPUT} value={d.client.email} onChange={(e) => setClient('email', e.target.value)} /></Field>
            </div>
          </Section>

          {d.country === 'IN' ? <IndiaFields d={d} set={(p) => set(p)} /> : <UaeFields d={d} set={(p) => set(p)} />}

          <Section title="Internal notes">
            <textarea rows={2} className={INPUT} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Only seen here, not in the agreement" />
          </Section>
        </fieldset>

        <div className="min-w-0">
          <div className="sticky top-4 flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-2">
            <div className="border-b border-gray-100 px-5 py-3 text-xs font-medium uppercase tracking-wider text-gray-500 dark:border-violet-900/30">Live preview</div>
            <div className="overflow-y-auto px-6 py-5">
              {check.issues.length > 0 && (
                <div className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                  <p className="font-medium">Still needed before saving:</p>
                  <ul className="mt-1 list-disc pl-4">{check.issues.slice(0, 8).map((i) => <li key={i}>{i}</li>)}</ul>
                </div>
              )}
              {check.blocks ? <Preview blocks={check.blocks} /> : <p className="text-sm text-gray-400">Fill in the form to see the agreement.</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function IndiaFields({ d, set }: { d: IndiaData; set: (p: Partial<IndiaData>) => void }) {
  const setP = (i: number, patch: Partial<Platform>) => set({ platforms: d.platforms.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  return (
    <>
      <Section title="Platforms and scope" hint="Full management covers account management, ads, launches, listings and reconciliation (Annexure A2 to A7). Advertising only covers ads (A3).">
        <div className="flex flex-col gap-3">
          {d.platforms.map((p, i) => (
            <div key={i} className="rounded-xl border border-gray-200 p-3 dark:border-violet-900/40">
              <div className="flex gap-2">
                <input className={INPUT} value={p.name} placeholder="Platform name, e.g. Amazon.in - Clicktech (Vendor / 1P)" onChange={(e) => setP(i, { name: e.target.value })} />
                <button type="button" className={cn(BTN_GHOST, 'px-2')} onClick={() => set({ platforms: d.platforms.filter((_, j) => j !== i) })} aria-label="Remove platform"><Trash2 className="h-4 w-4" /></button>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <select className={INPUT} value={p.level} onChange={(e) => setP(i, { level: e.target.value as Platform['level'] })}>{LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select>
                {p.level === 'full' && <select className={INPUT} value={p.basis} onChange={(e) => setP(i, { basis: e.target.value })} title="What the variable fee is charged on">{BASES.map((b) => <option key={b}>{b}</option>)}</select>}
                {p.level === 'full' && <input className={INPUT} inputMode="numeric" placeholder="Monthly floor (Rs.), blank = none" value={numIn(p.floor)} onChange={(e) => setP(i, { floor: toNumOrNull(e.target.value) })} />}
              </div>
              {p.level === 'full' && (
                <label className="mt-2 flex items-center gap-2 text-xs text-gray-600 dark:text-violet-200/70">
                  <input type="checkbox" checked={p.vendor} onChange={(e) => setP(i, { vendor: e.target.checked })} /> Amazon Vendor (1P) partner, e.g. Clicktech or Cocoblu: adds purchase-order management and the PO tracker
                </label>
              )}
            </div>
          ))}
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((x) => <button key={x.label} type="button" className={cn(BTN_GHOST, 'py-1 text-xs')} onClick={() => set({ platforms: [...d.platforms, { ...x.p }] })}><Plus className="h-3.5 w-3.5" /> {x.label}</button>)}
          </div>
        </div>
      </Section>

      <Section title="Commercials" hint="All fees are before GST. Ad spend is paid by the client to the platform; Backbone charges nothing on it.">
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">Monthly retainer</p>
          {d.retainer.map((r, i) => (
            <div key={i} className="flex gap-2">
              <input className={INPUT} value={r.period} onChange={(e) => set({ retainer: d.retainer.map((x, j) => (j === i ? { ...x, period: e.target.value } : x)) })} placeholder="From the commencement date up to and including November 2026" />
              <input className={cn(INPUT, 'w-40')} inputMode="numeric" value={numIn(r.amount)} onChange={(e) => set({ retainer: d.retainer.map((x, j) => (j === i ? { ...x, amount: toNum(e.target.value) } : x)) })} placeholder="Rs. per month" />
              {d.retainer.length > 1 && <button type="button" className={cn(BTN_GHOST, 'px-2')} onClick={() => set({ retainer: d.retainer.filter((_, j) => j !== i) })} aria-label="Remove"><Trash2 className="h-4 w-4" /></button>}
            </div>
          ))}
          <button type="button" className={cn(BTN_GHOST, 'self-start py-1 text-xs')} onClick={() => set({ retainer: [...d.retainer, { period: '', amount: NaN }] })}><Plus className="h-3.5 w-3.5" /> Add a step-up period</button>
          <div className="mt-2 max-w-xs">
            <Field label="Variable fee (% of chargeable base)" hint="0 = retainer only. Charged per platform on the basis above, above its floor if one is set.">
              <input className={INPUT} inputMode="decimal" value={numIn(d.variablePct)} onChange={(e) => set({ variablePct: toNum(e.target.value) })} />
            </Field>
          </div>
        </div>
      </Section>
    </>
  );
}

function UaeFields({ d, set }: { d: UaeData; set: (p: Partial<UaeData>) => void }) {
  return (
    <>
      <Section title="Scope (Clause 1)" hint="The first service line is written for you with the brand and country. Add one service per line below.">
        <div className="grid gap-3">
          <Field label="Country the brand is managed in"><input className={INPUT} value={d.territory} onChange={(e) => set({ territory: e.target.value })} placeholder="the UAE" /></Field>
          <Field label="Services, one per line">
            <textarea rows={7} className={INPUT} value={d.scope.join('\n')} onChange={(e) => set({ scope: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) })} />
          </Field>
        </div>
      </Section>
      <Section title="Commercials (Annexure I)">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Monthly retainer (INR)"><input className={INPUT} inputMode="numeric" value={numIn(d.retainerInr)} onChange={(e) => set({ retainerInr: toNum(e.target.value) })} /></Field>
          <Field label="Same in USD (optional)"><input className={INPUT} inputMode="numeric" value={numIn(d.retainerUsd)} onChange={(e) => set({ retainerUsd: toNumOrNull(e.target.value) })} /></Field>
          <div className="sm:col-span-2"><Field label="Retainer remarks"><input className={INPUT} value={d.retainerRemarks} onChange={(e) => set({ retainerRemarks: e.target.value })} /></Field></div>
          <Field label="Variable fee %" hint="0 = no variable row"><input className={INPUT} inputMode="decimal" value={numIn(d.variablePct)} onChange={(e) => set({ variablePct: toNum(e.target.value) })} /></Field>
          <Field label="Variable fee is charged on"><input className={INPUT} value={d.variableNote} onChange={(e) => set({ variableNote: e.target.value })} placeholder="On incremental sales above INR 35 Lakhs" /></Field>
        </div>
      </Section>
    </>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-violet-900/40 dark:bg-surface-dark-2">
      <h2 className="text-sm font-semibold text-gray-900 dark:text-white">{title}</h2>
      {hint && <p className="mt-0.5 text-xs text-gray-500 dark:text-violet-300/55">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Preview({ blocks }: { blocks: Block[] }) {
  return (
    <div className="font-serif text-[13px] leading-relaxed text-gray-900 dark:text-gray-100">
      {blocks.map((b, k) => {
        if (b.t === 'title') return <p key={k} className="mb-3 mt-2 text-center font-bold">{b.text}</p>;
        if (b.t === 'h') return <p key={k} className="mb-1.5 mt-3 font-bold">{b.text}</p>;
        if (b.t === 'p') return <p key={k} className={cn('mb-2 whitespace-pre-line text-justify', b.bold && 'font-bold', b.center && 'text-center', b.indent && 'pl-6')}>{b.text}</p>;
        if (b.t === 'list') return <div key={k} className="mb-2">{b.items.map((it, i) => <div key={i} className="mb-1 flex gap-2 pl-4"><span className="w-6 shrink-0">{listLabel(b.style, i)}</span><span className="text-justify">{it}</span></div>)}</div>;
        if (b.t === 'table') return (
          <table key={k} className="mb-3 w-full border-collapse text-center text-[12px]">
            <thead><tr>{b.head.map((h, i) => <th key={i} className="border border-gray-400 px-2 py-1" style={{ width: `${b.widths[i]}%` }}>{h}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, ri) => <tr key={ri}>{r.map((v, ci) => <td key={ci} className="border border-gray-400 px-2 py-1">{v}</td>)}</tr>)}</tbody>
          </table>
        );
        if (b.t === 'sign') return <div key={k} className="my-3 grid grid-cols-2 gap-4">{[b.left, b.right].map((col, c) => <div key={c}>{col.map((l, i) => <p key={i} className={cn(i === 0 && 'font-bold', 'min-h-[1.2em]')}>{l}</p>)}</div>)}</div>;
        if (b.t === 'break') return <hr key={k} className="my-6 border-dashed border-gray-300" />;
        return null;
      })}
    </div>
  );
}

const PATH_LABEL: Record<string, string> = {
  legalName: 'Company legal name', address: 'Address', registration: 'PAN / incorporation', signatoryName: 'Signatory name', signatoryDesignation: 'Signatory designation',
  phone: 'Contact number', email: 'Notice email', brand: 'Brand', business: 'What the company sells', invoiceEntity: 'Invoices billed to',
  agreementDate: 'Agreement date', commencementDate: 'Start date', paymentDays: 'Payment days', platforms: 'Platforms', retainer: 'Retainer', variablePct: 'Variable fee',
  territory: 'Country', scope: 'Services', retainerInr: 'Retainer (INR)', retainerUsd: 'Retainer (USD)', name: 'Platform name', amount: 'Retainer amount', period: 'Retainer period', floor: 'Floor',
};
function labelFor(path: PropertyKey[]): string {
  const last = [...path].reverse().find((p) => typeof p === 'string') as string | undefined;
  const idx = path.find((p) => typeof p === 'number') as number | undefined;
  const base = (last && PATH_LABEL[last]) || 'Field';
  return idx != null ? `${base} (row ${idx + 1})` : base;
}
