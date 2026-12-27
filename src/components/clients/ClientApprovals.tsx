'use client';

import { useMemo, useRef, useState } from 'react';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { toast } from 'sonner';
import { BadgeCheck, CheckCircle2, ClipboardCheck, Copy, FileText, Loader2, Mail, MessageCircle, Paperclip, Plus, ShieldAlert, X, XCircle, PencilLine, Clock, Ban, Eye } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatBytes } from '@/lib/taskMedia';
import { ACCEPT, MAX_FILES, MAX_TOTAL_BYTES, requestState, type RequestState } from '@/lib/approvalRequestRules';
import { useContacts } from '@/hooks/useClientProfile';
import { useApprovalRequests, useCreateApprovalRequest, useRevokeApprovalRequest, type ApprovalRequestRow } from '@/hooks/useApprovalRequests';

const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

const STATE: Record<RequestState, { label: string; cls: string; Icon: typeof Clock }> = {
  OPEN:     { label: 'Waiting',           cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300', Icon: Clock },
  APPROVED: { label: 'Approved',          cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300', Icon: CheckCircle2 },
  CHANGES:  { label: 'Changes requested', cls: 'bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300', Icon: PencilLine },
  REJECTED: { label: 'Rejected',          cls: 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300', Icon: XCircle },
  EXPIRED:  { label: 'Expired',           cls: 'bg-gray-100 text-gray-600 dark:bg-white/5 dark:text-gray-400', Icon: Clock },
  REVOKED:  { label: 'Withdrawn',         cls: 'bg-gray-100 text-gray-600 dark:bg-white/5 dark:text-gray-400', Icon: Ban },
};

const stateOf = (r: ApprovalRequestRow) => requestState({ decision: r.decision, revokedAt: r.revokedAt ? new Date(r.revokedAt) : null, expiresAt: new Date(r.expiresAt) });

const waText = (title: string, url: string) => `Hi, please review and approve "${title}" here: ${url}`;
const waLink = (phone: string | null, text: string) => `https://wa.me/${(phone ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

/** Approval requests for one client: make a link with workings, share it on WhatsApp or mail, and see the signed answers. */
export function ClientApprovals({ clientId, clientName, canManage }: { clientId: string; clientName: string; canManage: boolean }) {
  const { data, isLoading, error } = useApprovalRequests(clientId, canManage);
  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState<(ApprovalRequestRow & { url: string; emailed: boolean }) | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'waiting' | 'answered'>('all');

  const rows = useMemo(() => (data ?? []).filter((r) => {
    const s = stateOf(r);
    return filter === 'all' || (filter === 'waiting' ? s === 'OPEN' : s === 'APPROVED' || s === 'REJECTED' || s === 'CHANGES');
  }), [data, filter]);

  if (!canManage) {
    return <p className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-violet-300/60">Approval requests are not available.</p>;
  }

  const waiting = (data ?? []).filter((r) => stateOf(r) === 'OPEN').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white p-5 dark:border-violet-900/40 dark:bg-surface-dark-3">
        <ClipboardCheck className="h-5 w-5 text-brand" />
        <div className="min-w-[200px] flex-1">
          <p className="text-sm font-medium text-gray-900 dark:text-white">Approvals from {clientName}</p>
          <p className="text-xs text-gray-500 dark:text-violet-300/60">Send a link with the workings on WhatsApp or mail. The brand confirms by email code, and who approved, when and from where is recorded here.</p>
        </div>
        <button type="button" onClick={() => { setMade(null); setCreating(true); }} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover">
          <Plus className="h-4 w-4" /> New approval request
        </button>
      </div>

      <div className="flex gap-1 text-xs">
        {(['all', 'waiting', 'answered'] as const).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={cn('rounded-full px-3 py-1 font-medium', filter === f ? 'bg-brand text-white' : 'text-gray-500 hover:bg-gray-100 dark:text-violet-300/60 dark:hover:bg-white/5')}>
            {f === 'all' ? 'All' : f === 'waiting' ? `Waiting${waiting ? ` (${waiting})` : ''}` : 'Answered'}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3">
        {isLoading ? <div className="h-32 animate-pulse bg-gray-100 dark:bg-surface-dark-2" />
          : error ? <p className="p-6 text-sm text-rose-600">{(error as Error).message}</p>
          : rows.length === 0 ? <p className="p-8 text-center text-sm text-gray-500 dark:text-violet-300/60">{data?.length ? 'Nothing here.' : 'No approval requests yet.'}</p>
          : (
            <ul className="divide-y divide-gray-100 dark:divide-violet-900/25">
              {rows.map((r) => <RequestRow key={r.id} r={r} expanded={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)} clientId={clientId} />)}
            </ul>
          )}
      </div>

      {creating && <CreateModal clientId={clientId} onClose={() => setCreating(false)} onMade={(m) => { setCreating(false); setMade(m); }} />}
      {made && <ShareModal made={made} onClose={() => setMade(null)} />}
    </div>
  );
}

function RequestRow({ r, expanded, onToggle, clientId }: { r: ApprovalRequestRow; expanded: boolean; onToggle: () => void; clientId: string }) {
  const s = stateOf(r);
  const { label, cls, Icon } = STATE[s];
  const revoke = useRevokeApprovalRequest(clientId);
  const answered = s === 'APPROVED' || s === 'REJECTED' || s === 'CHANGES';

  return (
    <li>
      <button type="button" onClick={onToggle} className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-gray-50 dark:hover:bg-white/[0.03]">
        <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', cls)}><Icon className="h-3 w-3" />{label}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-gray-900 dark:text-white">{r.title}</span>
          <span className="block truncate text-xs text-gray-500 dark:text-violet-300/55">
            {answered ? `${r.approverName ?? 'Client'} · ${fmt(r.decidedAt!)}` : `Sent ${formatDistanceToNow(parseISO(r.createdAt), { addSuffix: true })}${r.sentToName ? ` to ${r.sentToName}` : ''} by ${r.createdBy ?? '—'}`}
            {!answered && (r.firstViewedAt ? ` · opened ${r.viewCount}×` : ' · not opened yet')}
          </span>
        </span>
        {r.files.length > 0 && <span className="flex shrink-0 items-center gap-1 text-xs text-gray-400"><Paperclip className="h-3.5 w-3.5" />{r.files.length}</span>}
      </button>

      {expanded && (
        <div className="space-y-4 border-t border-gray-100 bg-gray-50/60 px-5 py-4 text-sm dark:border-violet-900/25 dark:bg-white/[0.02]">
          <p className="whitespace-pre-line text-gray-700 dark:text-gray-100/80">{r.details}</p>

          {r.files.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {r.files.map((f) => (
                <li key={f.i}>
                  <a href={`/api/approval-requests/${r.id}/files/${f.i}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:border-brand dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-gray-100">
                    <FileText className="h-3.5 w-3.5" />{f.name}<span className="text-gray-400">{formatBytes(f.size)}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}

          {answered ? (
            <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-violet-900/40 dark:bg-surface-dark-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">Record of the answer</p>
              <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1.5 text-sm">
                <dt className="text-gray-500">Answer</dt><dd className="font-medium text-gray-900 dark:text-white">{label}</dd>
                <dt className="text-gray-500">By</dt><dd className="text-gray-900 dark:text-white">{r.approverName}</dd>
                {r.approverEmail && (<><dt className="text-gray-500">Email</dt><dd className="flex items-center gap-1.5 text-gray-900 dark:text-white">{r.approverEmail}{r.emailVerified && <span className="inline-flex items-center gap-0.5 text-xs font-medium text-emerald-600"><BadgeCheck className="h-3.5 w-3.5" />verified by code</span>}</dd></>)}
                {r.approverPhone && (<><dt className="text-gray-500">WhatsApp</dt><dd className="flex items-center gap-1.5 text-gray-900 dark:text-white">{r.approverPhone}<span className="inline-flex items-center gap-0.5 text-xs font-medium text-amber-600"><ShieldAlert className="h-3.5 w-3.5" />not verified</span></dd></>)}
                <dt className="text-gray-500">When</dt><dd className="text-gray-900 dark:text-white">{fmt(r.decidedAt!)}</dd>
                {r.comment && (<><dt className="text-gray-500">Note</dt><dd className="whitespace-pre-line text-gray-900 dark:text-white">{r.comment}</dd></>)}
                <dt className="text-gray-500">From</dt><dd className="break-all text-xs text-gray-500">{r.approverIp ?? 'unknown address'} · {r.approverAgent ?? 'unknown device'}</dd>
              </dl>
            </div>
          ) : (
            <p className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-violet-300/55">
              <Eye className="h-3.5 w-3.5" />{r.firstViewedAt ? `First opened ${fmt(r.firstViewedAt)}, ${r.viewCount} time${r.viewCount === 1 ? '' : 's'} in all.` : 'Not opened yet.'}
              {s === 'OPEN' && ` Expires ${fmt(r.expiresAt)}.`}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-violet-300/55">
            <span>Created {fmt(r.createdAt)} by {r.createdBy ?? '—'}{r.sentToName || r.sentToEmail || r.sentToPhone ? ` for ${[r.sentToName, r.sentToEmail, r.sentToPhone].filter(Boolean).join(' · ')}` : ''}.</span>
            {s === 'OPEN' && (
              <button type="button" disabled={revoke.isPending} onClick={() => { if (confirm('Withdraw this request? The link will stop working.')) revoke.mutate(r.id); }} className="ml-auto rounded-lg px-3 py-1.5 font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10">
                Withdraw link
              </button>
            )}
          </div>
          {s === 'OPEN' && <p className="text-xs text-gray-400">The link itself is shown only once, when it is made. To resend, withdraw this one and make a new one.</p>}
        </div>
      )}
    </li>
  );
}

export type ApprovalKind = 'EVENT_PLAN' | 'MONTHLY_PLAN' | 'STOCK_PO';
export const KIND_LABEL: Record<ApprovalKind, string> = { EVENT_PLAN: 'Event plan', MONTHLY_PLAN: 'Monthly plan', STOCK_PO: 'Stock and PO' };
export interface ApprovalPreset { title: string; details: string; files: File[]; kind: ApprovalKind; ref?: string }
export const approvalWaText = (title: string, url: string) => waText(title, url);
export const approvalWaLink = (phone: string | null, text: string) => waLink(phone, text);

/** The form that makes an approval link. Planning opens it with the working already attached (`preset`). */
export function CreateModal({ clientId, onClose, onMade, preset }: { clientId: string; onClose: () => void; onMade: (m: ApprovalRequestRow & { url: string; emailed: boolean }) => void; preset?: ApprovalPreset }) {
  const create = useCreateApprovalRequest(clientId);
  const { data: contacts } = useContacts(clientId);
  const fileInput = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(preset?.title ?? '');
  const [details, setDetails] = useState(preset?.details ?? '');
  const [files, setFiles] = useState<File[]>(preset?.files ?? []);
  const [kind, setKind] = useState<ApprovalKind | ''>(preset?.kind ?? '');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [days, setDays] = useState(14);
  const [emailLink, setEmailLink] = useState(true);
  const total = files.reduce((n, f) => n + f.size, 0);

  const pickContact = (id: string) => {
    const c = contacts?.find((x) => x.id === id);
    if (!c) return;
    setName(c.name); setEmail(c.email ?? ''); setPhone(c.phone ?? '');
  };

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const next = [...files, ...Array.from(list)].slice(0, MAX_FILES);
    if (files.length + list.length > MAX_FILES) toast.error(`At most ${MAX_FILES} files.`);
    setFiles(next);
  };

  const submit = () => {
    if (total > MAX_TOTAL_BYTES) { toast.error('The files are too big together (4 MB at most).'); return; }
    const fd = new FormData();
    fd.set('title', title); fd.set('details', details); fd.set('days', String(days));
    if (name.trim()) fd.set('sentToName', name.trim());
    if (email.trim()) fd.set('sentToEmail', email.trim());
    if (phone.trim()) fd.set('sentToPhone', phone.trim());
    fd.set('emailLink', emailLink && email.trim() ? '1' : '0');
    if (kind) fd.set('kind', kind);
    if (preset?.ref) fd.set('ref', preset.ref);
    for (const f of files) fd.append('files', f);
    create.mutate(fd, { onSuccess: onMade });
  };

  const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand focus:outline-none dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-white';
  const label = 'mb-1 block text-xs font-medium text-gray-600 dark:text-violet-300/70';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-gray-200 bg-white p-6 shadow-xl dark:border-violet-900/40 dark:bg-surface-dark-2">
        <div className="mb-4 flex items-center justify-between">
          <p className="text-base font-semibold text-gray-900 dark:text-white">New approval request</p>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-white/5" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3">
          <div>
            <label className={label}>Type</label>
            <select value={kind} onChange={(e) => setKind(e.target.value as ApprovalKind | '')} disabled={!!preset} className={input}>
              <option value="">General</option>
              {(Object.keys(KIND_LABEL) as ApprovalKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
          </div>
          <div><label className={label}>What needs approval</label><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} placeholder="e.g. December ads budget increase to ₹3,00,000" className={input} /></div>
          <div><label className={label}>Details for the brand</label><textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={5} maxLength={5000} placeholder="What you propose, why, and what happens once they approve." className={input} /></div>
          <div>
            <label className={label}>Supporting workings (optional)</label>
            <input ref={fileInput} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <button type="button" onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-xs font-medium text-gray-600 hover:border-brand hover:text-brand dark:border-violet-900/50 dark:text-violet-300/70"><Paperclip className="h-3.5 w-3.5" />Attach PDF, Excel, CSV, Word or images</button>
            {files.length > 0 && (
              <ul className="mt-2 space-y-1">
                {files.map((f, i) => (
                  <li key={i} className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-100/80">
                    <FileText className="h-3.5 w-3.5 shrink-0" /><span className="min-w-0 flex-1 truncate">{f.name}</span><span className="text-gray-400">{formatBytes(f.size)}</span>
                    <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} className="text-gray-400 hover:text-rose-600" aria-label={`Remove ${f.name}`}><X className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
                <li className={cn('text-[11px]', total > MAX_TOTAL_BYTES ? 'text-rose-600' : 'text-gray-400')}>{formatBytes(total)} of 4 MB. Saved in the client&apos;s Drive folder, under Approvals.</li>
              </ul>
            )}
          </div>

          <div className="rounded-lg bg-gray-50 p-3 dark:bg-white/[0.03]">
            <p className="mb-2 text-xs font-semibold text-gray-600 dark:text-violet-300/70">Who it is for</p>
            {!!contacts?.length && (
              <select onChange={(e) => pickContact(e.target.value)} defaultValue="" className={cn(input, 'mb-2')}>
                <option value="" disabled>Pick a saved contact…</option>
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}{c.role ? ` (${c.role})` : ''}</option>)}
              </select>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" className={input} />
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="WhatsApp number" className={input} />
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className={cn(input, 'sm:col-span-2')} />
            </div>
            <label className="mt-2 flex items-center gap-2 text-xs text-gray-600 dark:text-violet-300/70">
              <input type="checkbox" checked={emailLink} onChange={(e) => setEmailLink(e.target.checked)} disabled={!email.trim()} />
              Email the link to them from the portal
            </label>
          </div>

          <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-violet-300/70">
            Link works for
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-lg border border-gray-200 bg-white px-2 py-1 dark:border-violet-900/40 dark:bg-surface-dark-2">
              {[3, 7, 14, 30, 60].map((d) => <option key={d} value={d}>{d} days</option>)}
            </select>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-violet-900/40 dark:text-violet-200/70">Cancel</button>
          <button type="button" onClick={submit} disabled={create.isPending || title.trim().length < 3 || details.trim().length < 3} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50">
            {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Create link
          </button>
        </div>
      </div>
    </div>
  );
}

function ShareModal({ made, onClose }: { made: ApprovalRequestRow & { url: string; emailed: boolean }; onClose: () => void }) {
  const text = waText(made.title, made.url);
  const copy = async () => { await navigator.clipboard.writeText(made.url); toast.success('Link copied.'); };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-xl dark:border-violet-900/40 dark:bg-surface-dark-2">
        <p className="text-base font-semibold text-gray-900 dark:text-white">Link ready</p>
        <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/60">{made.emailed ? `Emailed to ${made.sentToEmail}. ` : ''}Copy it now: for safety it is shown only this once.</p>
        <div className="mt-4 flex gap-2">
          <input readOnly value={made.url} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-gray-100" />
          <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded-lg bg-brand px-3 text-sm font-medium text-white hover:bg-brand-hover"><Copy className="h-4 w-4" />Copy</button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a href={waLink(made.sentToPhone, text)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700"><MessageCircle className="h-4 w-4" />Send on WhatsApp</a>
          <a href={`mailto:${made.sentToEmail ?? ''}?subject=${encodeURIComponent(`Approval needed: ${made.title}`)}&body=${encodeURIComponent(text)}`} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-violet-900/40 dark:text-gray-100"><Mail className="h-4 w-4" />Open in mail</a>
        </div>
        <button type="button" onClick={onClose} className="mt-4 w-full rounded-lg px-3 py-2 text-sm text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5">Done</button>
      </div>
    </div>
  );
}
