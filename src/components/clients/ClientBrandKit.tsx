'use client';

import { useState } from 'react';
import { Check, Copy, ExternalLink, FolderOpen, Loader2, Palette, Pencil, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FIELD } from '@/components/clients/ClientTimeline';
import { useSaveBrandKit } from '@/hooks/useClientProfile';
import { EMPTY_KIT, brandKitSchema, kitIsEmpty, readKit, type BrandKit } from '@/lib/clientRules';
import { folderUrl } from '@/lib/clientDriveLinks';
import type { Client } from '@/types';

const LABEL = 'block text-xs font-medium text-gray-500 dark:text-violet-300/60 uppercase tracking-wider mb-1';

function Swatch({ name, hex }: { name: string; hex: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" onClick={() => { void navigator.clipboard?.writeText(hex).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }).catch(() => {}); }}
      className="group text-left w-28" title="Copy the colour code">
      <span className="block h-14 rounded-lg border border-black/10 dark:border-white/15" style={{ background: hex }} />
      <span className="mt-1 flex items-center justify-between text-xs">
        <span className="font-medium text-gray-900 dark:text-white truncate">{name || 'Colour'}</span>
        {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3 text-gray-400 opacity-0 group-hover:opacity-100" />}
      </span>
      <span className="text-[11px] font-mono text-gray-500 dark:text-violet-300/60">{hex.toUpperCase()}</span>
    </button>
  );
}

function Block({ title, text }: { title: string; text: string }) {
  return text ? (
    <div>
      <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">{title}</p>
      <p className="text-sm text-gray-800 dark:text-violet-100/90 whitespace-pre-wrap">{text}</p>
    </div>
  ) : null;
}

function Editor({ clientId, initial, onClose }: { clientId: string; initial: BrandKit; onClose: () => void }) {
  const save = useSaveBrandKit(clientId);
  const [kit, setKit] = useState<BrandKit>(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const upd = (patch: Partial<BrandKit>) => setKit((k) => ({ ...k, ...patch }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = brandKitSchema.safeParse(kit);
    if (!r.success) return setProblem(r.error.issues[0]?.message ?? 'Check the brand kit.');
    setProblem(null);
    save.mutate(r.data, { onSuccess: onClose });
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div>
        <p className={LABEL}>Colours</p>
        <div className="space-y-2">
          {kit.colors.map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(c.hex) ? c.hex : '#000000'} onChange={(e) => upd({ colors: kit.colors.map((x, j) => (j === i ? { ...x, hex: e.target.value } : x)) })} className="h-9 w-12 rounded border border-gray-200 dark:border-violet-900/40 bg-transparent p-0.5" aria-label="Pick colour" />
              <input value={c.hex} onChange={(e) => upd({ colors: kit.colors.map((x, j) => (j === i ? { ...x, hex: e.target.value } : x)) })} className={cn(FIELD, 'w-28 font-mono')} aria-label="Colour code" />
              <input value={c.name} onChange={(e) => upd({ colors: kit.colors.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} placeholder="Name (Brand navy)" maxLength={40} className={FIELD} />
              <button type="button" onClick={() => upd({ colors: kit.colors.filter((_, j) => j !== i) })} className="p-1.5 text-gray-400 hover:text-status-absent" aria-label="Remove colour"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          {kit.colors.length < 12 && <button type="button" onClick={() => upd({ colors: [...kit.colors, { name: '', hex: '#8e51ff' }] })} className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"><Plus className="w-3.5 h-3.5" /> Add colour</button>}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label className={LABEL}>Heading font</label><input value={kit.fonts.heading} onChange={(e) => upd({ fonts: { ...kit.fonts, heading: e.target.value } })} maxLength={80} placeholder="e.g. Poppins Bold" className={FIELD} /></div>
        <div><label className={LABEL}>Body font</label><input value={kit.fonts.body} onChange={(e) => upd({ fonts: { ...kit.fonts, body: e.target.value } })} maxLength={80} placeholder="e.g. Inter" className={FIELD} /></div>
      </div>

      <div><label className={LABEL}>Tone of voice</label><textarea value={kit.tone} onChange={(e) => upd({ tone: e.target.value })} rows={3} maxLength={1500} placeholder="e.g. Warm, simple, a little humour. Speaks like a helpful neighbour, never salesy." className={cn(FIELD, 'resize-y')} /></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label className={LABEL}>Always</label><textarea value={kit.dos} onChange={(e) => upd({ dos: e.target.value })} rows={3} maxLength={1500} placeholder="Use the logo on a white background…" className={cn(FIELD, 'resize-y')} /></div>
        <div><label className={LABEL}>Never</label><textarea value={kit.donts} onChange={(e) => upd({ donts: e.target.value })} rows={3} maxLength={1500} placeholder="No red. No competitor names…" className={cn(FIELD, 'resize-y')} /></div>
      </div>

      <div>
        <p className={LABEL}>Useful links (guidelines, Canva folder, website)</p>
        <div className="space-y-2">
          {kit.links.map((l, i) => (
            <div key={i} className="flex items-center gap-2">
              <input value={l.label} onChange={(e) => upd({ links: kit.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} placeholder="Label" maxLength={60} className={cn(FIELD, 'w-40')} />
              <input value={l.url} onChange={(e) => upd({ links: kit.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} placeholder="https://…" className={FIELD} />
              <button type="button" onClick={() => upd({ links: kit.links.filter((_, j) => j !== i) })} className="p-1.5 text-gray-400 hover:text-status-absent" aria-label="Remove link"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          {kit.links.length < 12 && <button type="button" onClick={() => upd({ links: [...kit.links, { label: '', url: '' }] })} className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"><Plus className="w-3.5 h-3.5" /> Add link</button>}
        </div>
      </div>

      {problem && <p className="text-xs text-status-absent">{problem}</p>}
      <div className="flex justify-end gap-3">
        <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white">Cancel</button>
        <button type="submit" disabled={save.isPending} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-50">{save.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save brand kit</button>
      </div>
    </form>
  );
}

/** Colours, fonts and how the brand talks, so anyone picking up the work gets it right. Logos live in the Drive "Brand assets" folder. */
export function ClientBrandKit({ client, canManage }: { client: Client; canManage: boolean }) {
  const kit = readKit(client.brandKit);
  const [editing, setEditing] = useState(false);
  const empty = kitIsEmpty(kit);

  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider flex items-center gap-1.5"><Palette className="w-3.5 h-3.5" /> Brand kit</p>
        <div className="flex items-center gap-2">
          {client.driveFolderId && (
            <a href={folderUrl(client.driveFolderId)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border border-gray-200 dark:border-violet-900/40 text-gray-800 dark:text-violet-100 hover:bg-gray-50 dark:hover:bg-white/5">
              <FolderOpen className="w-3.5 h-3.5" /> Logos and brand files in Drive
            </a>
          )}
          {canManage && !editing && <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border border-gray-200 dark:border-violet-900/40 text-gray-800 dark:text-violet-100 hover:bg-gray-50 dark:hover:bg-white/5"><Pencil className="w-3.5 h-3.5" /> {empty ? 'Set up' : 'Edit'}</button>}
        </div>
      </div>

      {editing ? <Editor clientId={client.id} initial={empty ? EMPTY_KIT : kit} onClose={() => setEditing(false)} /> : empty ? (
        <p className="text-sm text-gray-500 dark:text-violet-300/60">Nothing here yet.{canManage ? ' Add the brand colours, fonts and tone of voice so the whole team writes and designs the same way.' : ''}</p>
      ) : (
        <>
          {client.logoUrl && (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={client.logoUrl} alt={`${client.name} logo`} className="size-16 rounded-lg object-contain border border-gray-200 dark:border-violet-900/40 bg-white p-1" />
              <p className="text-xs text-gray-500 dark:text-violet-300/60">Main logo (change it at the top of the profile)</p>
            </div>
          )}
          {kit.colors.length > 0 && <div><p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-2">Colours</p><div className="flex flex-wrap gap-4">{kit.colors.map((c, i) => <Swatch key={i} {...c} />)}</div></div>}
          {(kit.fonts.heading || kit.fonts.body) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Block title="Heading font" text={kit.fonts.heading} /><Block title="Body font" text={kit.fonts.body} />
            </div>
          )}
          <Block title="Tone of voice" text={kit.tone} />
          {(kit.dos || kit.donts) && <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><Block title="Always" text={kit.dos} /><Block title="Never" text={kit.donts} /></div>}
          {kit.links.length > 0 && (
            <div>
              <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">Links</p>
              <ul className="space-y-1">{kit.links.map((l, i) => <li key={i}><a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm text-brand hover:underline"><ExternalLink className="w-3.5 h-3.5" /> {l.label}</a></li>)}</ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
