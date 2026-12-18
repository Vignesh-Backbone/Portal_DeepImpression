'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Search, Phone, Mail, Trash2, CalendarClock, UserPlus, Sparkles, X, Check, RefreshCw, FileCheck2 } from 'lucide-react';
import { unzipSync, strFromU8 } from 'fflate';
import { cn } from '@/lib/utils';
import { STAGES, followUpStatus, stageLabel } from '@/lib/finance/funnel';
import { istDayKey } from '@/lib/recurringSchedule';
import {
  useAddActivity, useAddFinalProposal, useConvertLead, useCreateLead, useDecideSuggestion, useDeleteLead, useLead, useLeads, useSalesSuggestions, useScanSuggestions, useUpdateLead, type Lead, type SalesSuggestion,
} from '@/hooks/useFinance';
import { BTN, BTN_GHOST, Field, INPUT, Modal, StatCard, inr } from '@/components/finance/ui';
import { useFinanceAccess } from '@/components/finance/AccessGate';
import { finalDeal, guessFinalFees, inrText } from '@/lib/finance/proposalDeck';

const SOURCES = ['Instagram', 'Facebook', 'Website', 'Referral', 'WhatsApp', 'Cold call', 'Event', 'Other'];

function FollowChip({ lead, today }: { lead: Lead; today: string }) {
  const s = followUpStatus(lead.stage, lead.nextFollowUp, today);
  if (!lead.nextFollowUp || !s) return null;
  const tone = s === 'overdue' ? 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400' : s === 'today' ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400' : 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-violet-200/70';
  const text = s === 'overdue' ? `Overdue · ${lead.nextFollowUp.slice(5)}` : s === 'today' ? 'Follow up today' : `Follow up ${lead.nextFollowUp.slice(5)}`;
  return <span className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold', tone)}><CalendarClock className="h-3 w-3" />{text}</span>;
}

// ── Add / edit ────────────────────────────────────────────────────────────────

function LeadForm({ initial, onSubmit, busy, submitLabel }: { initial?: Partial<Lead>; onSubmit: (v: Record<string, unknown>) => void; busy: boolean; submitLabel: string }) {
  const [f, setF] = useState({
    name: initial?.name ?? '', company: initial?.company ?? '', phone: initial?.phone ?? '', email: initial?.email ?? '',
    source: initial?.source ?? '', valueInr: initial?.valueInr != null ? String(initial.valueInr) : '', nextFollowUp: initial?.nextFollowUp ?? '', notes: initial?.notes ?? '',
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); onSubmit({ name: f.name, company: f.company || null, phone: f.phone || null, email: f.email || null, source: f.source || null, valueInr: f.valueInr === '' ? null : Number(f.valueInr), nextFollowUp: f.nextFollowUp || null, notes: f.notes || null }); }}
      className="space-y-4"
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label="Name *"><input value={f.name} onChange={set('name')} className={INPUT} required /></Field>
        <Field label="Company"><input value={f.company} onChange={set('company')} className={INPUT} /></Field>
        <Field label="Phone"><input value={f.phone} onChange={set('phone')} className={INPUT} /></Field>
        <Field label="Email"><input value={f.email} onChange={set('email')} type="email" className={INPUT} /></Field>
        <Field label="Source">
          <select value={f.source} onChange={set('source')} className={INPUT}><option value="">—</option>{SOURCES.map((s) => <option key={s}>{s}</option>)}</select>
        </Field>
        <Field label="Expected value (₹)"><input value={f.valueInr} onChange={set('valueInr')} type="number" min={0} className={INPUT} /></Field>
        <Field label="Next follow-up"><input value={f.nextFollowUp} onChange={set('nextFollowUp')} type="date" className={`${INPUT} dark:[color-scheme:dark]`} /></Field>
      </div>
      <Field label="Notes"><textarea value={f.notes} onChange={set('notes')} rows={3} className={`${INPUT} resize-none`} /></Field>
      <div className="flex justify-end"><button type="submit" disabled={busy || !f.name.trim()} className={BTN}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{submitLabel}</button></div>
    </form>
  );
}

function AddLeadModal({ onClose }: { onClose: () => void }) {
  const create = useCreateLead();
  return (
    <Modal title="Add a lead" onClose={onClose}>
      <LeadForm busy={create.isPending} submitLabel="Add lead" onSubmit={(v) => create.mutate(v, { onSuccess: onClose })} />
    </Modal>
  );
}

// ── The final proposal, as sent ───────────────────────────────────────────────

/** The text of a PowerPoint file, slide by slide, read in the browser (nothing is uploaded). */
async function pptxText(file: File): Promise<string> {
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.name) });
  return Object.keys(files)
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))
    .map((k) => [...strFromU8(files[k]).matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&apos;/g, "'")).join('\n'))
    .join('\n');
}

function FinalProposalModal({ lead, onClose }: { lead?: Lead; onClose: () => void }) {
  const add = useAddFinalProposal();
  const [brand, setBrand] = useState(lead ? (lead.company || lead.name) : '');
  const [email, setEmail] = useState(lead?.email ?? '');
  const [fileName, setFileName] = useState('');
  const [url, setUrl] = useState('');
  const [monthly, setMonthly] = useState('');
  const [oneTime, setOneTime] = useState('');
  const [variable, setVariable] = useState('');
  const [extra, setExtra] = useState('');
  const [stage, setStage] = useState('PROPOSAL');
  const [hint, setHint] = useState('');

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setFileName(f.name);
    if (!/\.pptx$/i.test(f.name)) { setHint('Desk reads the fees from PowerPoint files; for a PDF, type them below.'); return; }
    try {
      const g = guessFinalFees(await pptxText(f));
      if (g.monthlyInr != null) setMonthly(String(g.monthlyInr));
      if (g.oneTimeInr != null) setOneTime(String(g.oneTimeInr));
      if (g.variable) setVariable(g.variable);
      if (g.others) setExtra(g.others);
      setHint(g.monthlyInr != null ? 'Fees read from the file: check them before saving.' : 'No monthly fee found in the file: type the fees below.');
    } catch { setHint('Could not read the file: type the fees below.'); }
  };

  const n = (v: string) => Number(v.replace(/[^0-9.]/g, '')) || 0;
  const preview = finalDeal({ monthlyInr: n(monthly), oneTimeInr: n(oneTime), variable, extra });
  const ready = brand.trim() && fileName.trim() && (n(monthly) > 0 || n(oneTime) > 0);

  return (
    <Modal title="Add the final proposal to the sales funnel" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Brand"><input value={brand} onChange={(e) => setBrand(e.target.value)} disabled={!!lead} className={INPUT} placeholder="Sennheiser Professional" /></Field>
        <Field label="The proposal as sent (PowerPoint or PDF)"><input type="file" accept=".pptx,.pdf" onChange={(e) => pick(e.target.files?.[0])} className={INPUT} /></Field>
        <Field label="File name"><input value={fileName} onChange={(e) => setFileName(e.target.value)} className={INPUT} placeholder="Brand_x_Backbone_Proposal.pdf" /></Field>
        <Field label="Link to it (Drive or mail), optional"><input value={url} onChange={(e) => setUrl(e.target.value)} className={INPUT} placeholder="https://drive.google.com/…" /></Field>
        {hint && <p className="text-xs text-gray-500">{hint}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monthly fee (₹)"><input value={monthly} onChange={(e) => setMonthly(e.target.value)} inputMode="numeric" className={INPUT} /></Field>
          <Field label="One-time fees (₹)"><input value={oneTime} onChange={(e) => setOneTime(e.target.value)} inputMode="numeric" className={INPUT} /></Field>
        </div>
        <Field label="Variable fee"><input value={variable} onChange={(e) => setVariable(e.target.value)} className={INPUT} placeholder="3% of net sales" /></Field>
        <Field label="Other fees or options, kept as a note"><input value={extra} onChange={(e) => setExtra(e.target.value)} className={INPUT} placeholder="Content ₹1,50,000/month, optional" /></Field>
        <div className="grid grid-cols-2 gap-3">
          {!lead && <Field label="Contact email, optional"><input value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT} /></Field>}
          <Field label="Stage"><select value={stage} onChange={(e) => setStage(e.target.value)} className={INPUT}><option value="PROPOSAL">Proposal</option><option value="NEGOTIATION">Negotiation</option><option value="WON">Won</option></select></Field>
        </div>
        <p className="text-sm text-gray-700 dark:text-violet-200/80">Deal value {inrText(preview.value)} (first year of fixed fees){preview.terms ? ` · ${preview.terms}` : ''}</p>
        <button
          className={BTN} disabled={!ready || add.isPending}
          onClick={() => add.mutate({
            leadId: lead?.id, brand: brand.trim(), email: lead ? undefined : email.trim(), fileName: fileName.trim(), url: url.trim(),
            monthlyInr: n(monthly), oneTimeInr: n(oneTime) || null, variable: variable || null, extra: extra || null, stage,
          }, { onSuccess: onClose })}
        >{add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />} Add to sales funnel</button>
      </div>
    </Modal>
  );
}

// ── One lead ──────────────────────────────────────────────────────────────────

function LeadModal({ id, today, isAdmin, onClose }: { id: string; today: string; isAdmin: boolean; onClose: () => void }) {
  const { data: lead, isLoading } = useLead(id);
  const update = useUpdateLead();
  const del = useDeleteLead();
  const act = useAddActivity();
  const convert = useConvertLead();
  const [kind, setKind] = useState('NOTE');
  const [text, setText] = useState('');
  const [follow, setFollow] = useState('');
  const [lostReason, setLostReason] = useState('');
  const [askLost, setAskLost] = useState(false);
  const [final, setFinal] = useState(false);

  useEffect(() => { if (lead) setFollow(lead.nextFollowUp ?? ''); }, [lead?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal title={lead ? lead.name : 'Lead'} onClose={onClose} wide>
      {isLoading || !lead ? <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-brand" /></div> : (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={lead.stage}
                onChange={(e) => { if (e.target.value === 'LOST') setAskLost(true); else update.mutate({ id, stage: e.target.value }); }}
                className={`${INPUT} w-auto`}
              >
                {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <FollowChip lead={lead} today={today} />
            </div>
            {askLost && (
              <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900/40 dark:bg-red-950/20">
                <Field label="Why was it lost?"><input value={lostReason} onChange={(e) => setLostReason(e.target.value)} className={INPUT} placeholder="Budget, went elsewhere, no reply…" /></Field>
                <div className="flex gap-2">
                  <button className={BTN} onClick={() => update.mutate({ id, stage: 'LOST', lostReason: lostReason || null }, { onSuccess: () => setAskLost(false) })}>Mark as lost</button>
                  <button className={BTN_GHOST} onClick={() => setAskLost(false)}>Cancel</button>
                </div>
              </div>
            )}
            {lead.stage === 'LOST' && lead.lostReason && <p className="text-xs text-gray-500">Lost: {lead.lostReason}</p>}
            <div className="space-y-1 text-sm text-gray-600 dark:text-violet-200/70">
              {lead.company && <p>{lead.company}</p>}
              {lead.phone && <p className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" />{lead.phone}</p>}
              {lead.email && <p className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" />{lead.email}</p>}
              <p>Value {inr(lead.valueInr)}{lead.proposalFinal ? ' (final proposal, first year)' : lead.valueFromDeck ? ' (from the deck, first year)' : ''}{lead.source ? ` · ${lead.source}` : ''}</p>
              {lead.proposalName && (
                <p className="text-xs">
                  {lead.proposalFinal ? 'Final proposal' : 'Proposal'}: {lead.proposalUrl ? <a href={lead.proposalUrl} target="_blank" rel="noreferrer" className="text-brand hover:underline">{lead.proposalName}</a> : lead.proposalName}
                  {lead.proposalAt ? ` · ${new Date(lead.proposalAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}` : ''}
                </p>
              )}
              {lead.terms && <p className="text-xs">Fees: {lead.terms}</p>}
            </div>
            <details className="rounded-lg border border-gray-200 p-3 dark:border-violet-900/40">
              <summary className="cursor-pointer text-sm font-medium text-gray-700 dark:text-violet-200/70">Edit details</summary>
              <div className="mt-4"><LeadForm initial={lead} busy={update.isPending} submitLabel="Save" onSubmit={(v) => update.mutate({ id, ...v })} /></div>
            </details>
            <div className="flex flex-wrap gap-2">
              <button className={BTN_GHOST} onClick={() => setFinal(true)}><FileCheck2 className="h-4 w-4" /> {lead.proposalFinal ? 'Replace final proposal' : 'Add final proposal'}</button>
              {lead.stage === 'WON' && !lead.clientId && isAdmin && (
                <button className={BTN_GHOST} disabled={convert.isPending} onClick={() => convert.mutate(id)}><UserPlus className="h-4 w-4" /> Add to Client Directory</button>
              )}
              {lead.clientId && <span className="text-xs text-green-600">In the Client Directory</span>}
              <button className={cn(BTN_GHOST, 'text-red-600')} onClick={() => { if (confirm(`Delete ${lead.name} and its history? This cannot be undone.`)) del.mutate(id, { onSuccess: onClose }); }}>
                <Trash2 className="h-4 w-4" /> Delete
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">Log activity</p>
            <div className="flex gap-2">
              <select value={kind} onChange={(e) => setKind(e.target.value)} className={`${INPUT} w-28`}>
                <option value="NOTE">Note</option><option value="CALL">Call</option><option value="MEETING">Meeting</option><option value="EMAIL">Email</option>
              </select>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="What happened?" className={INPUT} />
            </div>
            <div className="flex items-end gap-2">
              <Field label="Next follow-up"><input type="date" value={follow} onChange={(e) => setFollow(e.target.value)} className={`${INPUT} dark:[color-scheme:dark]`} /></Field>
              <button
                className={BTN} disabled={!text.trim() || act.isPending}
                onClick={() => act.mutate({ id, kind, text, nextFollowUp: follow || null }, { onSuccess: () => setText('') })}
              >Save</button>
            </div>
            <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {lead.activities.map((a) => (
                <li key={a.id} className="rounded-lg bg-gray-50 px-3 py-2 text-sm dark:bg-surface-dark-3/50">
                  <p className="text-gray-800 dark:text-gray-100">{a.text}</p>
                  <p className="mt-0.5 text-[11px] text-gray-400">{a.kind === 'STAGE' ? 'Stage' : a.kind.charAt(0) + a.kind.slice(1).toLowerCase()} · {new Date(a.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {final && lead && <FinalProposalModal lead={lead} onClose={() => setFinal(false)} />}
    </Modal>
  );
}

// ── What Desk spotted ─────────────────────────────────────────────────────────

const HINT = { INVITE: 'Invite', PROPOSAL: 'Proposal', MINUTES: 'Minutes', TASK: 'Task', MAIL: 'Mail' } as const;

function SuggestionRow({ s }: { s: SalesSuggestion }) {
  const decide = useDecideSuggestion();
  const [brand, setBrand] = useState(s.brand);
  const [stage, setStage] = useState(s.stage);
  return (
    <li className="rounded-lg border border-violet-200 bg-white p-3 dark:border-violet-900/40 dark:bg-surface-dark-3">
      <div className="flex flex-wrap items-center gap-2">
        <input value={brand} onChange={(e) => setBrand(e.target.value)} aria-label="Brand name" className={`${INPUT} w-48`} />
        <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage" className={`${INPUT} w-36`}>
          {STAGES.filter((x) => x.value !== 'LOST').map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
        </select>
        {s.leadId && <span className="text-xs text-gray-500">already in the funnel: moves it</span>}
        <div className="flex-1" />
        <button className={BTN} disabled={decide.isPending || !brand.trim()} onClick={() => decide.mutate({ id: s.id, action: 'add', brand: brand.trim(), stage })}><Check className="h-4 w-4" /> {s.leadId ? 'Move' : 'Add'}</button>
        <button className={BTN_GHOST} disabled={decide.isPending} onClick={() => decide.mutate({ id: s.id, action: 'dismiss' })}><X className="h-4 w-4" /> Not a deal</button>
      </div>
      <ul className="mt-2 space-y-0.5">
        {s.signals.map((g) => (
          <li key={g.ref} className="text-xs text-gray-600 dark:text-violet-200/70">
            <span className="mr-1.5 rounded bg-violet-50 px-1 py-0.5 text-[10px] font-semibold uppercase text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">{HINT[g.kind] ?? g.kind}</span>
            {g.link ? <a href={g.link} target={g.link.startsWith('http') ? '_blank' : undefined} rel="noreferrer" className="hover:underline">{g.text}</a> : g.text}
          </li>
        ))}
      </ul>
    </li>
  );
}

function Suggestions({ isAdmin }: { isAdmin: boolean }) {
  const { data } = useSalesSuggestions(isAdmin);
  const scan = useScanSuggestions();
  if (!isAdmin) return null;
  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-4 dark:border-violet-900/40 dark:bg-violet-950/10">
      <div className="mb-2 flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-violet-600" />
        <p className="text-sm font-semibold text-gray-900 dark:text-white">Add to sales funnel?</p>
        <span className="text-xs text-gray-500">Brands Desk spotted in invites, mails, tasks and minutes but is not sure about. Clear ones it adds by itself (see each deal's history).</span>
        <div className="flex-1" />
        <button className={BTN_GHOST} disabled={scan.isPending} onClick={() => scan.mutate()}>{scan.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Look now</button>
      </div>
      {data?.length ? <ul className="space-y-2">{data.map((s) => <SuggestionRow key={s.id} s={s} />)}</ul> : <p className="text-xs text-gray-500">Nothing waiting.</p>}
    </div>
  );
}

// ── Board ─────────────────────────────────────────────────────────────────────

export function SalesBoard() {
  const { data, isLoading, error } = useLeads();
  const { data: access } = useFinanceAccess();
  const update = useUpdateLead();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [addingFinal, setAddingFinal] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const today = istDayKey();

  const leads = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.leads ?? []).filter((l) => !t || [l.name, l.company, l.phone, l.email, l.source].some((v) => v?.toLowerCase().includes(t)));
  }, [data, q]);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-brand" /></div>;
  if (error || !data) return <p className="py-10 text-center text-sm text-status-absent">Could not load the leads. Please try again.</p>;

  const s = data.summary;
  const due = data.leads.filter((l) => ['overdue', 'today'].includes(followUpStatus(l.stage, l.nextFollowUp, today) ?? '')).length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Open pipeline" value={inr(s.openValue)} note={`${s.openCount} open lead${s.openCount === 1 ? '' : 's'}`} />
        <StatCard label="Likely to close" value={inr(s.weightedValue)} note="Value × usual chance per stage" />
        <StatCard label="Won" value={inr(s.won.value)} note={`${s.won.count} deal${s.won.count === 1 ? '' : 's'}`} tone="text-green-600" />
        <StatCard label="Win rate" value={s.winRate == null ? '—' : `${s.winRate}%`} note={`${s.won.count} won · ${s.lost} lost`} />
        <StatCard label="Follow-ups due" value={String(due)} note="Today or overdue" tone={due ? 'text-amber-600' : undefined} />
      </div>

      <Suggestions isAdmin={!!access?.isAdmin} />

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-64 max-w-full">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search leads…" className={`${INPUT} pl-9`} />
        </div>
        <div className="flex-1" />
        <button className={BTN_GHOST} onClick={() => setAddingFinal(true)}><FileCheck2 className="h-4 w-4" /> Add final proposal</button>
        <button className={BTN} onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add lead</button>
      </div>

      <div className="flex gap-4 overflow-x-auto pb-3">
        {STAGES.map((st) => {
          const col = leads.filter((l) => l.stage === st.value);
          const total = col.reduce((n, l) => n + (l.valueInr ?? 0), 0);
          return (
            <div key={st.value} className="w-64 shrink-0 rounded-xl bg-gray-50 p-3 dark:bg-surface-dark-3/50">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: st.color }} /><span className="text-sm font-semibold text-gray-900 dark:text-white">{st.label}</span><span className="text-xs text-gray-400">{col.length}</span></div>
                <span className="text-xs tabular-nums text-gray-500">{inr(total)}</span>
              </div>
              <div className="space-y-2">
                {col.map((l) => (
                  <div key={l.id} className="cursor-pointer rounded-lg border border-gray-200 bg-white p-3 transition-colors hover:border-violet-300 dark:border-violet-900/40 dark:bg-surface-dark-3" onClick={() => setOpen(l.id)}>
                    <p className="text-sm font-medium text-gray-900 dark:text-white">{l.name}</p>
                    {l.company && <p className="text-xs text-gray-500">{l.company}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {l.valueInr != null && <span className="text-xs font-semibold tabular-nums text-gray-700 dark:text-gray-100">{inr(l.valueInr)}</span>}
                      <FollowChip lead={l} today={today} />
                    </div>
                    <select
                      value={l.stage} aria-label={`Move ${l.name}`}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => { if (e.target.value === 'LOST') setOpen(l.id); else update.mutate({ id: l.id, stage: e.target.value }); }}
                      className="mt-2 w-full rounded border border-gray-200 bg-transparent px-1.5 py-1 text-xs text-gray-600 dark:border-violet-900/40 dark:text-violet-200/70"
                    >
                      {STAGES.map((x) => <option key={x.value} value={x.value}>{stageLabel(x.value)}</option>)}
                    </select>
                  </div>
                ))}
                {col.length === 0 && <p className="px-1 py-3 text-center text-xs text-gray-400">Nothing here</p>}
              </div>
            </div>
          );
        })}
      </div>

      {adding && <AddLeadModal onClose={() => setAdding(false)} />}
      {addingFinal && <FinalProposalModal onClose={() => setAddingFinal(false)} />}
      {open && <LeadModal id={open} today={today} isAdmin={!!access?.isAdmin} onClose={() => setOpen(null)} />}
    </div>
  );
}
