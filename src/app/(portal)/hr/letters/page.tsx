'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, Eye, FileText, Loader2, Mail, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useDebounce } from '@/hooks/useDebounce';
import { useEmployees } from '@/hooks/useEmployees';
import { useUIStore } from '@/store/useUIStore';
import { ctcRows, splitCtc } from '@/lib/ctc';
import { DEFAULT_HOURS, DEFAULT_LOCATION, KINDS, KIND_LABEL, type LetterData, type LetterKind, type LetterStatus } from '@/lib/hrLetters/types';
import { cn } from '@/lib/utils';

interface LetterRow {
  id: string; kind: LetterKind; personName: string; personEmail?: string | null; userId?: string | null; status: LetterStatus;
  sentAt?: string | null; sentTo?: string | null; sentByName?: string | null; createdByName?: string; updatedAt: string;
}
interface Mailbox { address: string | null; canSend: boolean }

const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';
const label = 'mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const card = 'rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3';
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:text-violet-100 dark:hover:bg-white/5';
const primary = 'inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50';
const inr = (v: number) => `₹${v.toLocaleString('en-IN')}`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const STATUS: Record<LetterStatus, { text: string; cls: string }> = {
  DRAFT: { text: 'Draft', cls: 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-violet-100' },
  ISSUED: { text: 'Issued', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200' },
  SENT: { text: 'Emailed', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200' },
};

const blank = (kind: LetterKind): LetterData => ({
  kind, name: '', date: today(), email: '', phone: '', address: '', designation: '', department: '', reportingTo: '', workingHours: DEFAULT_HOURS,
  joiningDate: '', ctc: 0, variable: 0, employeeId: '', gender: '', location: DEFAULT_LOCATION, contract: true, contractTakeHome: 0,
  lastWorkingDate: '', signatoryName: '', signatoryTitle: '',
});

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: init?.body ? { 'Content-Type': 'application/json' } : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong. Try again.');
  return json as T;
}

function Field({ id, text, children, wide, hint }: { id: string; text: string; children: React.ReactNode; wide?: boolean; hint?: string }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <label htmlFor={id} className={label}>{text}</label>
      {children}
      {hint ? <p className="mt-1 text-xs text-gray-500 dark:text-violet-300/55">{hint}</p> : null}
    </div>
  );
}

/** The form for one letter. `row` is set when editing a saved letter. */
function Editor({ row, start, onClose, onSaved }: { row: LetterRow | null; start: LetterData; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<LetterData>(start);
  const [userId, setUserId] = useState<string | null>(row?.userId ?? null);
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'preview'>('');
  const search = useDebounce(find, 300);
  const found = useEmployees({ search: search.trim().length >= 2 ? search.trim() : undefined });
  const set = <K extends keyof LetterData>(k: K, v: LetterData[K]) => setD((p) => ({ ...p, [k]: v }));
  const k = d.kind, pay = k === 'OFFER' || k === 'LOA';
  const split = useMemo(() => splitCtc(d.ctc, d.variable), [d.ctc, d.variable]);
  const rows = useMemo(() => ctcRows(split).filter((r) => ['basic', 'hra', 'special', 'epf', 'gratuity', 'pt', 'takeHome'].includes(r.key)), [split]);

  const txt = (key: keyof LetterData, id: string, placeholder = '') => (
    <input id={id} className={input} placeholder={placeholder} value={String(d[key] ?? '')} onChange={(e) => set(key, e.target.value as never)} />
  );
  const date = (key: 'date' | 'joiningDate' | 'lastWorkingDate', id: string) => (
    <input id={id} type="date" className={input} value={d[key]} onChange={(e) => set(key, e.target.value)} />
  );
  const money = (key: 'ctc' | 'variable' | 'contractTakeHome', id: string) => (
    <input id={id} inputMode="numeric" className={input} placeholder="0" value={d[key] ? d[key].toLocaleString('en-IN') : ''}
      onChange={(e) => set(key, Number(e.target.value.replace(/[^\d]/g, '')) || 0)} />
  );

  const save = async () => {
    setBusy('save');
    try {
      if (row) await api(`/api/hr/letters/${row.id}`, { method: 'PATCH', body: JSON.stringify({ data: d, userId }) });
      else await api('/api/hr/letters', { method: 'POST', body: JSON.stringify({ data: d, userId }) });
      toast.success('Saved as a draft.');
      onSaved();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };
  const preview = async () => {
    setBusy('preview');
    try {
      const res = await fetch('/api/hr/letters/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: d }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not make the preview.');
      window.open(URL.createObjectURL(await res.blob()), '_blank', 'noopener');
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };

  return (
    <div className={cn(card, 'p-4')}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">{row ? 'Edit' : 'New'}: {KIND_LABEL[k]}</h2>
        <button onClick={onClose} aria-label="Close the form" className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
      </div>

      <div className="mt-3 rounded-lg bg-gray-50 p-3 dark:bg-white/5">
        <label htmlFor="find" className={label}>Fill from an employee (optional)</label>
        <input id="find" className={input} placeholder="Type a name. Leave empty for a new candidate." value={find} onChange={(e) => setFind(e.target.value)} />
        {search.trim().length >= 2 && (found.data?.data.length ?? 0) > 0 ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {found.data!.data.slice(0, 8).map((e) => (
              <button key={e.id} className={ghost} onClick={() => {
                setUserId(e.id); setFind('');
                setD((p) => ({ ...p, name: e.name, email: e.email ?? p.email, phone: e.phone ?? p.phone, designation: e.designation ?? p.designation, department: e.department ?? p.department,
                  joiningDate: e.joiningDate ? new Date(e.joiningDate).toISOString().slice(0, 10) : p.joiningDate, reportingTo: e.manager?.name ?? p.reportingTo }));
              }}>{e.name}{e.designation ? ` · ${e.designation}` : ''}</button>
            ))}
          </div>
        ) : null}
        <p className="mt-2 text-xs text-gray-500 dark:text-violet-300/55">
          {userId ? <>Linked to an employee: they will see this letter under HR once it is issued. <button className="text-brand underline" onClick={() => setUserId(null)}>Unlink</button></> : 'Not linked to an employee account, so only admins can see it.'}
        </p>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="name" text="Full name">{txt('name', 'name')}</Field>
        <Field id="date" text={k === 'NDA' ? 'Agreement date' : 'Letter date'}>{date('date', 'date')}</Field>
        <Field id="email" text="Email" hint="Used when the letter is emailed.">{txt('email', 'email', 'name@example.com')}</Field>
        {k === 'LOA' ? <Field id="phone" text="Phone">{txt('phone', 'phone')}</Field> : null}
        {k === 'LOA' || k === 'NDA' ? (
          <Field id="address" text="Home address" wide hint="One line per row, as it should appear on the letter.">
            <textarea id="address" rows={3} className={input} value={d.address} onChange={(e) => set('address', e.target.value)} />
          </Field>
        ) : null}
        {k !== 'NDA' ? <Field id="designation" text="Designation">{txt('designation', 'designation')}</Field> : null}
        {k === 'OFFER' ? <Field id="department" text="Department">{txt('department', 'department')}</Field> : null}
        {k === 'OFFER' ? <Field id="reportingTo" text="Reporting to">{txt('reportingTo', 'reportingTo', 'Mr. / Ms. …')}</Field> : null}
        {k !== 'NDA' ? <Field id="joiningDate" text={k === 'RELIEVING' ? 'Date of joining' : k === 'OFFER' ? 'Employment start date' : 'Date of joining'}>{date('joiningDate', 'joiningDate')}</Field> : null}
        {k === 'OFFER' ? <Field id="workingHours" text="Working hours" wide>{txt('workingHours', 'workingHours')}</Field> : null}
        {k === 'RELIEVING' ? <Field id="lastWorkingDate" text="Last working day">{date('lastWorkingDate', 'lastWorkingDate')}</Field> : null}
        {k === 'RELIEVING' ? <Field id="signatoryName" text="Signed by">{txt('signatoryName', 'signatoryName')}</Field> : null}
        {k === 'RELIEVING' ? <Field id="signatoryTitle" text="Signatory’s title">{txt('signatoryTitle', 'signatoryTitle', 'COO')}</Field> : null}
        {pay ? <Field id="ctc" text="Annual CTC (₹)" hint="The whole yearly package, variable pay included.">{money('ctc', 'ctc')}</Field> : null}
        {pay ? <Field id="variable" text="Of which variable pay (₹ a year)" hint="Leave empty if there is none.">{money('variable', 'variable')}</Field> : null}
        {k === 'OFFER' ? <Field id="employeeId" text="Employee ID" hint="Leave empty to show a dash.">{txt('employeeId', 'employeeId')}</Field> : null}
        {pay ? (
          <Field id="gender" text="Gender">
            <select id="gender" className={input} value={d.gender} onChange={(e) => set('gender', e.target.value)}>
              <option value="">Not stated</option><option>Female</option><option>Male</option><option>Other</option>
            </select>
          </Field>
        ) : null}
        {pay ? <Field id="location" text="Location">{txt('location', 'location')}</Field> : null}
        {k === 'OFFER' ? (
          <div className="sm:col-span-2">
            <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-violet-100">
              <input type="checkbox" checked={d.contract} onChange={(e) => set('contract', e.target.checked)} className="h-4 w-4 rounded border-gray-300 text-brand focus:ring-brand" />
              First two months are on contract (as in the standard offer letter)
            </label>
            {d.contract ? <div className="mt-3 max-w-xs"><Field id="contractTakeHome" text="Monthly take-home in those two months (₹)">{money('contractTakeHome', 'contractTakeHome')}</Field></div> : null}
          </div>
        ) : null}
      </div>

      {pay && d.ctc > 0 ? (
        <div className="mt-4 rounded-lg bg-gray-50 p-3 text-sm dark:bg-white/5">
          <p className="font-medium text-gray-900 dark:text-white">Salary annexure (from the salary calculator)</p>
          {split.ok ? (
            <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
              {rows.map((r) => <div key={r.key}><dt className="text-xs text-gray-500 dark:text-violet-300/55">{r.label}</dt><dd className="tabular-nums text-gray-900 dark:text-white">{inr(r.annual)}</dd></div>)}
            </dl>
          ) : <p className="mt-1 text-amber-700 dark:text-amber-300">This CTC is too small for the structure: nothing is left for the special allowance.</p>}
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className={ghost} onClick={preview} disabled={!!busy}>{busy === 'preview' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />} Preview PDF</button>
        <button className={primary} onClick={save} disabled={!!busy || (pay && d.ctc > 0 && !split.ok)}>{busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save draft</button>
      </div>
    </div>
  );
}

/** The confirm step before a letter is emailed. Nothing is sent until "Send now" is pressed. */
function SendDialog({ row, mailbox, senderName, onClose, onSent }: { row: LetterRow; mailbox: Mailbox; senderName: string; onClose: () => void; onSent: () => void }) {
  const [to, setTo] = useState(row.personEmail ?? '');
  const [subject, setSubject] = useState(`${KIND_LABEL[row.kind]} - ${row.personName}`);
  const [message, setMessage] = useState(`Dear ${row.personName},\n\nPlease find attached your ${KIND_LABEL[row.kind].toLowerCase()}.\n\nRegards,\n${senderName}\nBBONE Global Marketing Solutions Pvt Ltd`);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api(`/api/hr/letters/${row.id}/send`, { method: 'POST', body: JSON.stringify({ to, subject, message, confirm: true }) });
      toast.success(`Emailed to ${to}.`);
      onSent();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Email this letter">
      <div className={cn(card, 'w-full max-w-lg p-5')}>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">Email this letter</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-violet-200/70">
          {KIND_LABEL[row.kind]} for {row.personName}, attached as a PDF. Sent from <strong>{mailbox.address ?? 'HR’s mailbox'}</strong>. Once emailed, the letter can no longer be changed or deleted.
        </p>
        {!mailbox.address ? <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">HR’s mailbox is not connected to the portal yet. Download the PDF and send it from your own email for now.</p>
          : !mailbox.canSend ? <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Only the person signed in as {mailbox.address} can send. You can still download the PDF.</p> : null}
        <div className="mt-4 flex flex-col gap-3">
          <Field id="to" text="To"><input id="to" className={input} value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" /></Field>
          <Field id="subject" text="Subject"><input id="subject" className={input} value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
          <Field id="message" text="Message"><textarea id="message" rows={7} className={input} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <a className={ghost} href={`/api/hr/letters/${row.id}/download?format=pdf&inline=1`} target="_blank" rel="noreferrer"><Eye className="h-4 w-4" /> Check the PDF</a>
          <button className={ghost} onClick={onClose} disabled={busy}>Cancel</button>
          <button className={primary} onClick={send} disabled={busy || !mailbox.canSend || !to.trim()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Send now</button>
        </div>
      </div>
    </div>
  );
}

/** HR letters. Admins make, save and email them; everyone else sees the letters issued to them. */
export default function HrLettersPage() {
  const { user, isLoading: authLoading } = useAuth();
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('HR letters'); }, [setPageTitle]);
  const [rows, setRows] = useState<LetterRow[] | null>(null);
  const [admin, setAdmin] = useState(false);
  const [mailbox, setMailbox] = useState<Mailbox>({ address: null, canSend: false });
  const [failed, setFailed] = useState('');
  const [edit, setEdit] = useState<{ row: LetterRow | null; start: LetterData } | null>(null);
  const [sending, setSending] = useState<LetterRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<LetterRow | null>(null);

  const load = useCallback(async () => {
    try {
      const j = await api<{ data: LetterRow[]; admin: boolean; mailbox?: Mailbox }>('/api/hr/letters');
      setRows(j.data); setAdmin(j.admin); if (j.mailbox) setMailbox(j.mailbox); setFailed('');
    } catch (e) { setFailed((e as Error).message); }
  }, []);
  useEffect(() => { if (!authLoading) void load(); }, [authLoading, load]);

  const act = async (fn: () => Promise<unknown>, done: string) => { try { await fn(); toast.success(done); await load(); } catch (e) { toast.error((e as Error).message); } };
  const openEdit = async (row: LetterRow) => {
    try { const j = await api<{ data: { data: LetterData } }>(`/api/hr/letters/${row.id}`); setEdit({ row, start: { ...blank(row.kind), ...j.data.data } }); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    catch (e) { toast.error((e as Error).message); }
  };

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div>
        <Link href="/hr" className="inline-flex items-center gap-1 text-sm text-brand hover:underline"><ArrowLeft className="h-4 w-4" /> HR</Link>
        <h1 className="mt-1 text-2xl font-semibold text-gray-900 dark:text-white">{admin ? 'HR letters' : 'My letters'}</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">
          {admin ? 'Offer letter, letter of appointment, NDA and relieving letter, on Backbone’s own wording and letterhead. Fill in the details, check the PDF, then download or email it.' : 'Letters HR has issued to you.'}
        </p>
      </div>

      {admin && !edit ? (
        <div className="flex flex-wrap gap-2">
          {KINDS.map((kind) => <button key={kind} className={primary} onClick={() => setEdit({ row: null, start: blank(kind) })}><Plus className="h-4 w-4" /> {KIND_LABEL[kind]}</button>)}
        </div>
      ) : null}
      {admin && edit ? <Editor key={edit.row?.id ?? `new-${edit.start.kind}`} row={edit.row} start={edit.start} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); }} /> : null}

      {failed ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-300">{failed}</p> : null}
      {rows === null && !failed ? <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div> : null}
      {rows && rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-200 p-8 text-center text-sm text-gray-500 dark:border-white/10 dark:text-violet-300/55">
          <FileText className="mx-auto mb-2 h-6 w-6" />{admin ? 'No letters yet. Pick a kind above to make the first one.' : 'No letters have been issued to you yet.'}
        </div>
      ) : null}

      {rows && rows.length > 0 ? (
        <div className={cn(card, 'overflow-x-auto')}>
          <table className="w-full min-w-[640px]">
            <thead><tr>{['Letter', 'For', 'Status', 'Updated', ''].map((h) => <th key={h} className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-100 dark:divide-white/5">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-white">{KIND_LABEL[r.kind]}</td>
                  <td className="px-4 py-3 text-sm text-gray-700 dark:text-violet-100">{r.personName}</td>
                  <td className="px-4 py-3 text-sm">
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS[r.status].cls)}>{STATUS[r.status].text}</span>
                    {r.status === 'SENT' && r.sentTo ? <span className="mt-1 block text-xs text-gray-500 dark:text-violet-300/55">to {r.sentTo}{r.sentAt ? `, ${day(r.sentAt)}` : ''}</span> : null}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-500 dark:text-violet-300/55">{day(r.updatedAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <a className={ghost} href={`/api/hr/letters/${r.id}/download?format=pdf`}><Download className="h-4 w-4" /> PDF</a>
                      {admin ? <a className={ghost} href={`/api/hr/letters/${r.id}/download?format=docx`}><Download className="h-4 w-4" /> Word</a> : null}
                      {admin && r.status !== 'SENT' ? (
                        <>
                          <button className={ghost} onClick={() => openEdit(r)}><Pencil className="h-4 w-4" /> Edit</button>
                          <button className={ghost} onClick={() => act(() => api(`/api/hr/letters/${r.id}`, { method: 'PATCH', body: JSON.stringify({ status: r.status === 'DRAFT' ? 'ISSUED' : 'DRAFT' }) }), r.status === 'DRAFT' ? 'Marked as issued.' : 'Back to draft.')}>
                            {r.status === 'DRAFT' ? 'Mark issued' : 'Back to draft'}
                          </button>
                          <button className={ghost} onClick={() => setSending(r)}><Mail className="h-4 w-4" /> Email</button>
                          <button className={ghost} aria-label={`Delete the ${KIND_LABEL[r.kind]} for ${r.personName}`} onClick={() => setConfirmDelete(r)}><Trash2 className="h-4 w-4" /></button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {sending ? <SendDialog row={sending} mailbox={mailbox} senderName={user?.name ?? 'HR'} onClose={() => setSending(null)} onSent={() => { setSending(null); void load(); }} /> : null}
      {confirmDelete ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Delete this letter">
          <div className={cn(card, 'w-full max-w-sm p-5')}>
            <p className="text-sm text-gray-800 dark:text-violet-100">Delete the {KIND_LABEL[confirmDelete.kind].toLowerCase()} for {confirmDelete.personName}? This cannot be undone.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button className={ghost} onClick={() => setConfirmDelete(null)}>Keep it</button>
              <button className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700" onClick={() => { const r = confirmDelete; setConfirmDelete(null); void act(() => api(`/api/hr/letters/${r.id}`, { method: 'DELETE' }), 'Deleted.'); }}>Delete</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
