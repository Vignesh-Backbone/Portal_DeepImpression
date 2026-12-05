import type { Metadata } from 'next';
import { findByToken, linkState } from '@/lib/approvalLinks';
import { ApproveForm } from './ApproveForm';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Review & approve',
  robots: { index: false, follow: false },
  referrer: 'no-referrer', // the link is the key: never pass it on to sites the client clicks through to
};

/** Public page a client opens from an approval link: see the work, approve it or ask for changes. */
export default async function ApprovePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await findByToken(token);

  const shell = (children: React.ReactNode) => (
    <main className="min-h-screen bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 px-4 py-10 dark:from-[#120c24] dark:via-[#0b0817] dark:to-[#1a0f24]">
      <div className="mx-auto max-w-xl">
        <div className="mb-6 flex items-center gap-2">
          <img src="/icons/icon-192.png" alt="" className="size-8 rounded-lg" />
          <span className="text-sm font-semibold text-zinc-800 dark:text-white">Backbone Dungeon</span>
        </div>
        {children}
      </div>
    </main>
  );

  if (!found) {
    return shell(
      <div className="rounded-2xl border border-black/10 bg-white p-8 text-center shadow-sm dark:border-white/10 dark:bg-white/5">
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-white">This link isn&apos;t valid</h1>
        <p className="mt-2 text-sm text-zinc-500">Please check you copied the whole link, or ask the team for a new one.</p>
      </div>,
    );
  }

  const { link, task } = found;
  const state = linkState(link);
  const links = Array.isArray(task.deliverableLinks) ? (task.deliverableLinks as { label?: string; url?: string }[]).filter((l) => l?.url && /^https?:\/\//.test(l.url)) : [];

  return shell(
    <div className="overflow-hidden rounded-2xl border border-black/10 bg-white shadow-xl shadow-violet-500/5 dark:border-white/10 dark:bg-[#15121f]">
      <div className="border-b border-black/5 bg-gradient-to-r from-violet-600 to-fuchsia-600 px-6 py-5 text-white dark:border-white/10">
        <p className="text-xs font-medium uppercase tracking-wider text-white/75">{task.client?.name ? `For ${task.client.name}` : 'For review'}{task.deliverableVersion ? ` · version ${task.deliverableVersion}` : ''}</p>
        <h1 className="mt-1 text-xl font-semibold leading-snug">{task.title}</h1>
      </div>

      <div className="space-y-5 px-6 py-5">
        {task.description && (
          <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">{task.description.slice(0, 2000)}</p>
        )}

        {links.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">The work</p>
            <ul className="space-y-2">
              {links.map((l, i) => (
                <li key={i}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-3 rounded-xl border border-black/10 px-4 py-3 text-sm font-medium text-violet-700 transition-colors hover:border-violet-400 hover:bg-violet-50 dark:border-white/10 dark:text-violet-300 dark:hover:bg-white/5">
                    <span className="truncate">{l.label || l.url}</span>
                    <span aria-hidden>↗</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {state === 'OPEN' ? (
          <ApproveForm token={token} sentTo={link.sentTo} expiresAt={link.expiresAt.toISOString()} />
        ) : (
          <div className="rounded-xl bg-zinc-50 p-4 text-sm text-zinc-600 dark:bg-white/5 dark:text-zinc-300">
            {state === 'APPROVED' && <>✅ This was approved{link.decidedAt ? ` on ${link.decidedAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}` : ''}. Thank you!</>}
            {state === 'CHANGES' && <>✏️ Your change request was sent to the team. They&apos;ll share a new version soon.</>}
            {state === 'EXPIRED' && <>This link has expired. Ask the team for a new one.</>}
            {state === 'REVOKED' && <>This link was withdrawn by the team. They may have sent you a newer one.</>}
          </div>
        )}
      </div>
    </div>,
  );
}
