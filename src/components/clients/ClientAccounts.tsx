'use client';

import { useState } from 'react';
import { ExternalLink, FolderOpen, Hash, Pencil, Plus, Store, Tag, Trash2 } from 'lucide-react';
import { dataSourceOf, marketsOf, modelLabel, parseAsins, platformLogo, readAccounts, readBrands, type ClientBrand } from '@/lib/clientAccounts';
import { useSaveBrands } from '@/hooks/useClientProfile';
import type { Client } from '@/types';

/** The brand's seller/vendor accounts per market, the platforms it is live on, where the data comes from, and its Slack channel. */
export function ClientAccounts({ client, canManage = false }: { client: Client; canManage?: boolean }) {
  const accounts = readAccounts(client.accounts);
  const brands = readBrands(client.brands);
  if (!accounts.length && !brands.length && !client.slackChannelName && !client.kamName) return null;

  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6 mb-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider flex items-center gap-1.5 mr-auto">
          <Store className="w-3.5 h-3.5" /> Accounts and platforms
        </p>
        {client.kamName && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700 dark:bg-white/5 dark:text-violet-200">KAM: {client.kamName}</span>}
        {client.slackChannelName && (
          client.slackChannelUrl
            ? <a href={client.slackChannelUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-medium text-brand hover:underline dark:bg-violet-900/30 dark:text-violet-300"><Hash className="h-3 w-3" />{client.slackChannelName}</a>
            : <span className="inline-flex items-center gap-1 rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-medium text-brand dark:bg-violet-900/30 dark:text-violet-300"><Hash className="h-3 w-3" />{client.slackChannelName}</span>
        )}
      </div>

      <div className="space-y-3">
        {accounts.map((a, i) => (
          <div key={i} className="rounded-lg border border-gray-100 bg-gray-50 px-4 py-3 dark:border-violet-900/40 dark:bg-surface-dark-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-brand-light px-1.5 py-0.5 text-[11px] font-semibold text-brand dark:bg-violet-900/30 dark:text-violet-300">{a.market}</span>
              <span className="text-sm font-medium text-gray-900 dark:text-white">{a.legalName || 'Legal name not recorded'}</span>
              {a.driveFolderId && (
                <a href={`https://drive.google.com/drive/folders/${a.driveFolderId}`} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">
                  <FolderOpen className="h-3.5 w-3.5" /> Input folder <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            {a.platforms.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {a.platforms.map((p, j) => (
                  <li key={j} className="inline-flex items-center gap-2 rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-violet-100">
                    {platformLogo(p.name) && <img src={platformLogo(p.name)!} alt="" className="h-6 w-auto max-w-[72px] rounded-sm bg-white object-contain" />}
                    <span>
                    <span className="font-medium">{p.name}</span>
                    {modelLabel(p.model) && <span className="text-gray-500 dark:text-violet-300/60"> · {modelLabel(p.model)}</span>}
                    <span className="text-gray-400 dark:text-violet-300/45"> · data: {dataSourceOf(p.name)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>

      {(brands.length > 0 || (canManage && accounts.length > 0)) && (
        <BrandAsins clientId={client.id} clientName={client.name} brands={brands} markets={marketsOf(accounts)} canManage={canManage} />
      )}
    </div>
  );
}

const field = 'rounded-md border border-gray-200 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';

/** The brands under this client and which ASINs belong to each, per market. One client can own several brands. */
function BrandAsins({ clientId, clientName, brands, markets, canManage }: { clientId: string; clientName: string; brands: ClientBrand[]; markets: string[]; canManage: boolean }) {
  const save = useSaveBrands(clientId);
  const [open, setOpen] = useState<string | null>(null);   // brand being edited
  const [market, setMarket] = useState(markets[0] ?? 'India');
  const [text, setText] = useState('');
  const [newName, setNewName] = useState('');
  const [note, setNote] = useState('');

  const startEdit = (b: ClientBrand, m: string) => {
    setOpen(b.name); setMarket(m); setNote('');
    setText(b.asins.filter((a) => a.market === m).map((a) => a.asin).join('\n'));
  };
  const saveAsins = (b: ClientBrand) => {
    const { asins, bad } = parseAsins(text);
    if (bad.length) { setNote(`Not an ASIN: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? '…' : ''}`); return; }
    const next = brands.map((x) => x.name !== b.name ? x : { ...x, asins: [...x.asins.filter((a) => a.market !== market), ...asins.map((asin) => ({ asin, market }))] });
    save.mutate(next, { onSuccess: () => setOpen(null) });
  };
  const addBrand = () => {
    const name = newName.trim();
    if (!name) return;
    save.mutate([...brands, { name, asins: [] }], { onSuccess: () => setNewName('') });
  };
  const removeBrand = (b: ClientBrand) => {
    if (!window.confirm(`Remove ${b.name} and its ${b.asins.length} mapped ASIN(s) from ${clientName}?`)) return;
    save.mutate(brands.filter((x) => x.name !== b.name));
  };

  return (
    <div className="mt-4 border-t border-gray-100 pt-4 dark:border-violet-900/40">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-gray-400 dark:text-violet-300/45"><Tag className="h-3.5 w-3.5" /> Brands and ASINs</p>
      {brands.length === 0 && <p className="mb-2 text-sm text-gray-500 dark:text-violet-300/60">No brand is mapped yet. Add one to list its ASINs.</p>}
      <div className="space-y-2">
        {brands.map((b) => {
          const perMarket = markets.concat(b.asins.map((a) => a.market).filter((m) => !markets.includes(m))).filter((m, i, all) => all.indexOf(m) === i);
          return (
            <div key={b.name} className="rounded-lg border border-gray-100 px-4 py-3 dark:border-violet-900/40">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-gray-900 dark:text-white">{b.name}</span>
                <span className="text-xs text-gray-500 dark:text-violet-300/60">{b.asins.length} ASIN{b.asins.length === 1 ? '' : 's'}</span>
                {b.driveFolderId && (
                  <a href={`https://drive.google.com/drive/folders/${b.driveFolderId}`} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">
                    <FolderOpen className="h-3.5 w-3.5" /> Input folder <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {canManage && <button type="button" onClick={() => removeBrand(b)} disabled={save.isPending} aria-label={`Remove ${b.name}`} className={`${b.driveFolderId ? '' : 'ml-auto '}text-gray-400 hover:text-red-600`}><Trash2 className="h-3.5 w-3.5" /></button>}
              </div>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {perMarket.map((m) => {
                  const n = b.asins.filter((a) => a.market === m).length;
                  return (
                    <li key={m} className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-violet-100">
                      <span className="font-medium">{m}</span> · {n} ASIN{n === 1 ? '' : 's'}
                      {canManage && <button type="button" onClick={() => startEdit(b, m)} aria-label={`Edit ${b.name} ASINs for ${m}`} className="text-brand hover:opacity-70"><Pencil className="h-3 w-3" /></button>}
                    </li>
                  );
                })}
              </ul>
              {open === b.name && (
                <div className="mt-3">
                  <label className="block text-xs font-medium text-gray-600 dark:text-violet-200">{b.name} ASINs in {market} (one per line; Amazon links work too)</label>
                  <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} spellCheck={false} className={`${field} mt-1 w-full font-mono`} />
                  {note && <p className="mt-1 text-xs text-red-600">{note}</p>}
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => saveAsins(b)} disabled={save.isPending} className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">{save.isPending ? 'Saving…' : 'Save'}</button>
                    <button type="button" onClick={() => setOpen(null)} className="rounded-md px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-100 dark:text-violet-200 dark:hover:bg-white/5">Cancel</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {canManage && (
        <div className="mt-3 flex gap-2">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addBrand(); }} placeholder="Add a brand" maxLength={80} aria-label="New brand name" className={`${field} w-48`} />
          <button type="button" onClick={addBrand} disabled={!newName.trim() || save.isPending} className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 disabled:opacity-50 dark:border-violet-900/40 dark:text-violet-100"><Plus className="h-3.5 w-3.5" /> Add</button>
        </div>
      )}
    </div>
  );
}
