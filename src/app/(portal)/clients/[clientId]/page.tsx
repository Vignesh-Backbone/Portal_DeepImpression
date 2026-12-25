'use client';

import { CasesBoard } from '@/components/cases/CasesBoard';
import { useState, use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft, Pencil, Trash2, Building2, Globe, Mail, Phone, User as UserIcon,
  FolderKanban, AlertTriangle, Loader2, StickyNote,
} from 'lucide-react';
import { cn, formatDate } from '@/lib/utils';
import { useClient, useDeleteClient } from '@/hooks/useClients';
import { useAuth } from '@/hooks/useAuth';
import { ClientLogoUpload } from '@/components/clients/ClientLogoUpload';
import { EditClientModal } from '@/components/clients/EditClientModal';
import { ClientLogins } from '@/components/clients/ClientLogins';
import { ClientPortalUsers } from '@/components/clients/ClientPortalUsers';
import { ClientTimeline } from '@/components/clients/ClientTimeline';
import { ClientHealthBar } from '@/components/clients/ClientHealthBar';
import { ClientContacts } from '@/components/clients/ClientContacts';
import { ClientBrandKit } from '@/components/clients/ClientBrandKit';
import { ClientWork } from '@/components/clients/ClientWork';
import { ClientDeliverables } from '@/components/clients/ClientDeliverables';
import { ClientFiles } from '@/components/clients/ClientFiles';
import { ClientMoney } from '@/components/clients/ClientMoney';
import { ClientApprovals } from '@/components/clients/ClientApprovals';
import { ClientAccounts } from '@/components/clients/ClientAccounts';
import { ClientReports, clientReportsKey, fetchClientReports } from '@/components/clients/ClientReports';
import { PoTracker } from '@/components/flipkartPo/PoTracker';
import { PO_CLIENT_IDS, PO_PEOPLE } from '@/lib/flipkartPo/rules';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { SkeletonCard } from '@/components/shared/SkeletonCard';

const HEALTH_CONFIG: Record<string, { label: string; className: string }> = {
  on_track: { label: 'On Track', className: 'bg-status-present/10 text-status-present border-status-present/20' },
  at_risk:  { label: 'At Risk',  className: 'bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-950/20 dark:text-amber-400' },
  blocked:  { label: 'Blocked',  className: 'bg-status-absent/10 text-status-absent border-status-absent/20' },
};

type Tab = 'overview' | 'timeline' | 'brand' | 'work' | 'value' | 'cases' | 'approvals' | 'files' | 'reports' | 'pos';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'timeline', label: 'Timeline' }, { id: 'brand', label: 'Brand kit' },
  { id: 'work', label: 'Monthly work' }, { id: 'value', label: 'Work for the brand' }, { id: 'cases', label: 'Cases' }, { id: 'approvals', label: 'Approvals' }, { id: 'files', label: 'Files' },
  // Private dashboards for the brand (P&L): only on the clients Reports is switched on for
  { id: 'reports', label: 'Reports' },
  // Flipkart Minutes and Blinkit POs up to the payment: only on the clients in PO_CLIENT_IDS, for the people who run the tracker
  { id: 'pos', label: 'Marketplace POs' },
];

// ── Delete confirm ────────────────────────────────────────────────────────────

function DeleteClientDialog({ name, onClose, onConfirm, isPending }: { name: string; onClose: () => void; onConfirm: () => void; isPending: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white dark:bg-surface-dark-2 border border-gray-200 dark:border-violet-900/40 rounded-2xl shadow-xl p-6 w-full max-w-sm mx-4">
        <div className="flex items-start gap-3 mb-4">
          <div className="w-9 h-9 rounded-full bg-red-50 dark:bg-red-900/20 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4 text-status-absent" />
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-white">Delete &quot;{name}&quot;?</p>
            <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-1">
              This cannot be undone. Clients with projects or tasks cannot be deleted.
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 text-sm font-medium border border-gray-200 dark:border-violet-900/40 rounded-lg text-gray-700 dark:text-violet-200/70 hover:bg-gray-50 dark:hover:bg-surface-dark-3 transition-colors duration-150">
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={isPending}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-status-absent text-white rounded-lg hover:bg-red-700 disabled:opacity-60 transition-colors duration-150"
          >
            {isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function ClientDetailPage(props: { params: Promise<{ clientId: string }> }) {
  const params = use(props.params);
  const router = useRouter();
  const { isAdmin, user } = useAuth();
  // who may open this client's view: the same rule as /client-dashboards (admins, Operations, the account lead)
  const { data: previewable } = useQuery({ queryKey: ['client-views'], queryFn: async () => { const r = await fetch('/api/client-views'); return r.ok ? ((await r.json()).data as { clients: { id: string }[] }) : null; } });
  const sp = useSearchParams();
  // the PO tracker's people: admins, the Operations and Warehousing teams, and Afaq and Waseem by name (canUsePos on the server)
  const { data: opsTeam } = useQuery({ queryKey: ['wms-access'], enabled: PO_CLIENT_IDS.includes(params.clientId) && !isAdmin, queryFn: async () => { const r = await fetch('/api/wms/access'); return r.ok ? !!(await r.json()).data?.allowed : false; } });
  const seesPos = PO_CLIENT_IDS.includes(params.clientId) && (isAdmin || !!opsTeam || PO_PEOPLE.includes(user?.id ?? ''));
  const { data: reportsInfo } = useQuery({ queryKey: clientReportsKey(params.clientId), queryFn: () => fetchClientReports(params.clientId) });
  const seesReports = !!reportsInfo?.enabled;
  const { data: client, isLoading, isError } = useClient(params.clientId);
  const deleteClient = useDeleteClient();

  const [showEdit,   setShowEdit]   = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [picked, setTab] = useState<Tab>(TABS.some((t) => t.id === sp.get('tab')) ? (sp.get('tab') as Tab) : 'overview');
  const tab: Tab = (picked === 'pos' && !seesPos) || (picked === 'reports' && !seesReports) ? 'overview' : picked;

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto pb-10 space-y-5">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (isError || !client) {
    return (
      <div className="max-w-4xl mx-auto pb-10 text-center py-16">
        <Building2 className="w-10 h-10 text-gray-300 mx-auto mb-3" />
        <p className="text-sm text-gray-500 dark:text-violet-300/55">Client not found.</p>
        <button onClick={() => router.push('/clients')} className="mt-4 text-sm text-brand hover:underline">Back to Directory</button>
      </div>
    );
  }

  const isInactive = client.status === 'INACTIVE';
  const canManage = isAdmin || (!!client.accountLeadId && client.accountLeadId === user?.id);
  const canPreview = canManage || !!previewable?.clients.some((c) => c.id === client.id);

  return (
    <div className={cn('mx-auto pb-10', tab === 'pos' ? 'max-w-7xl' : 'max-w-4xl')}>
      {/* Back */}
      <button onClick={() => router.push('/clients')} className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-violet-300/55 hover:text-gray-900 dark:hover:text-white mb-5 transition-colors duration-150">
        <ArrowLeft className="w-4 h-4" /> Client Directory
      </button>

      {/* Hero card */}
      <div className={cn('bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6 mb-5', isInactive && 'opacity-75')}>
        <div className="flex flex-col sm:flex-row sm:items-start gap-5">
          <div className="shrink-0">
            {isAdmin ? (
              <ClientLogoUpload clientId={client.id} currentLogoUrl={client.logoUrl} clientName={client.name} size="lg" />
            ) : (
              <div className="w-[112px] h-[112px] rounded-xl overflow-hidden flex items-center justify-center bg-gray-100 dark:bg-surface-dark-3 border-2 border-white dark:border-violet-900/40 shadow-sm">
                {client.logoUrl ? (
                  <img src={client.logoUrl} alt={client.name} className="w-full h-full object-cover" />
                ) : (
                  <Building2 className="w-10 h-10 text-gray-300 dark:text-violet-400/35" />
                )}
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div>
                <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">{client.name}</h1>
                <p className="text-sm text-gray-500 dark:text-violet-300/55 mt-0.5">{client.industry ?? '—'}</p>
                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  <StatusBadge status={isInactive ? 'inactive' : 'active'} />
                  {client.accountLead && (
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-brand-light text-brand dark:bg-violet-900/30 dark:text-violet-300">
                      Lead: {client.accountLead.name}
                    </span>
                  )}
                </div>
              </div>

              {isAdmin && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => setShowEdit(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium border border-gray-200 dark:border-violet-900/40 rounded-lg text-gray-700 dark:text-violet-200/70 hover:bg-gray-50 dark:hover:bg-surface-dark-3 transition-colors duration-150"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    onClick={() => setShowDelete(true)}
                    className="p-2 rounded-lg text-gray-400 hover:text-status-absent hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors duration-150"
                    title="Delete client"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <ClientHealthBar client={client} canManage={canManage} isAdmin={isAdmin} />

      {/* Tabs */}
      <div className="flex gap-1 my-5 border-b border-gray-200 dark:border-violet-900/40 overflow-x-auto" role="tablist">
        {TABS.filter((t) => (t.id !== 'pos' || seesPos) && (t.id !== 'reports' || seesReports)).map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={cn('px-4 py-3 text-sm font-medium border-b-2 -mb-px whitespace-nowrap transition-colors', tab === t.id ? 'border-brand text-brand' : 'border-transparent text-gray-500 dark:text-violet-300/60 hover:text-gray-800 dark:hover:text-gray-100')}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'timeline' && <ClientTimeline clientId={client.id} />}
      {tab === 'brand' && <ClientBrandKit client={client} canManage={canManage} />}
      {tab === 'work' && <ClientDeliverables clientId={client.id} canManage={canManage} />}
      {tab === 'value' && <ClientWork clientId={client.id} />}
      {tab === 'cases' && <CasesBoard clientId={client.id} />}
      {tab === 'approvals' && <ClientApprovals clientId={client.id} clientName={client.name} canManage />}
      {tab === 'files' && <ClientFiles client={client} canManage={canManage} isAdmin={isAdmin} />}
      {tab === 'reports' && <ClientReports clientId={client.id} clientName={client.name} />}
      {tab === 'pos' && <PoTracker client={{ id: client.id, name: client.name }} />}

      {tab === 'overview' && (<>
      <ClientAccounts client={client} canManage={canManage} />

      {/* Contact info */}
      <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6 mb-5">
        <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-4">Contact Info</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <InfoRow icon={<UserIcon className="w-4 h-4" />} label="Contact Person" value={client.contactName} />
          <InfoRow icon={<Mail className="w-4 h-4" />} label="Email" value={client.contactEmail} href={client.contactEmail ? `mailto:${client.contactEmail}` : undefined} />
          <InfoRow icon={<Phone className="w-4 h-4" />} label="Phone" value={client.contactPhone} href={client.contactPhone ? `tel:${client.contactPhone}` : undefined} />
          <InfoRow
            icon={<Globe className="w-4 h-4" />}
            label="Website"
            value={client.website}
            href={client.website ? (client.website.startsWith('http') ? client.website : `https://${client.website}`) : undefined}
            external
          />
        </div>
        <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-4">Client since {formatDate(client.createdAt)}</p>
      </div>

      <ClientContacts clientId={client.id} canManage={canManage} />

      {isAdmin && <ClientMoney clientId={client.id} />}

      {/* Notes */}
      {client.notes && (
        <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6 mb-5">
          <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <StickyNote className="w-3.5 h-3.5" /> Notes
          </p>
          <p className="text-sm text-gray-700 dark:text-violet-200/70 whitespace-pre-wrap">{client.notes}</p>
        </div>
      )}

      {/* Logins for this brand (everyone: names only; secrets need approval) */}
      {canManage && <ClientPortalUsers clientId={client.id} clientName={client.name} />}
      {canPreview && (
        <a href={`/client?as=${encodeURIComponent(client.id)}`} target="_blank" rel="noopener" className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4 text-sm hover:border-brand/40 dark:border-violet-900/40 dark:bg-surface-dark-3">
          <span><span className="font-medium text-gray-900 dark:text-white">See what {client.name} sees</span><span className="block text-xs text-gray-500 dark:text-violet-300/55">Their client page, cases, daily work log and dashboards, read-only. Open to admins, Operations and the account lead.</span></span>
          <span className="text-brand">Open ↗</span>
        </a>
      )}

      <ClientLogins clientId={client.id} clientName={client.name} />

      {/* Meta ad performance (admins only) */}

      {/* Projects */}
      <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-6">
        <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-4 flex items-center gap-1.5">
          <FolderKanban className="w-3.5 h-3.5" /> Projects {client.projects && `(${client.projects.length})`}
        </p>
        {!client.projects || client.projects.length === 0 ? (
          <p className="text-sm text-gray-400 dark:text-violet-300/45 italic">No projects yet for this client.</p>
        ) : (
          <div className="space-y-2">
            {client.projects.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between px-4 py-3 bg-gray-50 dark:bg-surface-dark-3 rounded-lg border border-gray-100 dark:border-violet-900/40"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-mono font-medium px-1.5 py-0.5 rounded bg-brand-light text-brand dark:bg-violet-900/30 dark:text-violet-300 shrink-0">
                    {p.prefix}
                  </span>
                  <span className="text-sm font-medium text-gray-900 dark:text-white truncate">{p.name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {p.health && (
                    <span className={cn('text-[11px] font-medium px-2 py-0.5 rounded-full border', HEALTH_CONFIG[p.health]?.className)}>
                      {HEALTH_CONFIG[p.health]?.label ?? p.health}
                    </span>
                  )}
                  <span className="text-xs text-gray-400 dark:text-violet-300/45">
                    {p._count?.tasks ?? 0} task{(p._count?.tasks ?? 0) === 1 ? '' : 's'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      </>)}

      {showEdit && <EditClientModal client={client} onClose={() => setShowEdit(false)} />}
      {showDelete && (
        <DeleteClientDialog
          name={client.name}
          isPending={deleteClient.isPending}
          onClose={() => setShowDelete(false)}
          onConfirm={() => deleteClient.mutate(client.id, { onSuccess: () => router.push('/clients') })}
        />
      )}
    </div>
  );
}

// ── Info row helper ───────────────────────────────────────────────────────────

function InfoRow({ icon, label, value, href, external }: { icon: React.ReactNode; label: string; value: string | null; href?: string; external?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span className="text-gray-400 dark:text-violet-300/45 mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs text-gray-400 dark:text-violet-300/45">{label}</p>
        {value ? (
          href ? (
            <a href={href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined} className="text-sm text-brand hover:underline truncate block">
              {value}
            </a>
          ) : (
            <p className="text-sm text-gray-700 dark:text-violet-200/70 truncate">{value}</p>
          )
        ) : (
          <p className="text-sm text-gray-300 dark:text-violet-400/35">—</p>
        )}
      </div>
    </div>
  );
}
