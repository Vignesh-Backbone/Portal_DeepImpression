import type { Metadata } from 'next';
import { findRequestByToken, filesOf } from '@/lib/approvalRequestsServer';
import { DECISION_LABEL, requestState, type Decision } from '@/lib/approvalRequests';
import { formatBytes } from '@/lib/taskMedia';
import { RequestAnswerForm } from './RequestAnswerForm';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Approval request',
  robots: { index: false, follow: false },
  referrer: 'no-referrer', // the link is the key: never pass it on
};

const fmt = (d: Date) => d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Public page a brand opens from a KAM's approval link: read the request, open the workings, answer. */
export default async function ApprovalRequestPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await findRequestByToken(token);

  const shell = (children: React.ReactNode) => (
    <main className="min-h-screen bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 px-4 py-10 dark:from-[#120c24] dark:via-[#0b0817] dark:to-[#1a0f24]">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center gap-2">
          <img src="/icons/icon-192.png" alt="" className="size-8 rounded-lg" />
          <span className="text-sm font-semibold text-zinc-800 dark:text-white">Backbone</span>
        </div>
        {children}
      </div>
    </main>
  );

  if (!found) {
    return shell(
      <div className="rounded-2xl border border-black/10 bg-white p-8 text-center shadow-sm dark:border-white/10 dark:bg-white/5">
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-white">This link isn&apos;t valid</h1>
        <p className="mt-2 text-sm text-zinc-500">Please check you copied the whole link, or ask your Backbone account manager for a new one.</p>
      </div>,
    );
  }

  const { req: r, client, senderName } = found;
  const state = requestState(r);
  const files = r.revokedAt ? [] : filesOf(r.files);

  return shell(
    <div className="overflow-hidden rounded-2xl border border-black/10 bg-white shadow-xl shadow-violet-500/5 dark:border-white/10 dark:bg-[#15121f]">
      <div className="bg-gradient-to-r from-violet-600 to-fuchsia-600 px-6 py-5 text-white">
        <p className="text-xs font-medium uppercase tracking-wider text-white/75">Approval request for {client.name}</p>
        <h1 className="mt-1 text-xl font-semibold leading-snug">{r.title}</h1>
        <p className="mt-1 text-xs text-white/80">From {senderName}, Backbone · {fmt(r.createdAt)}</p>
      </div>

      <div className="space-y-5 px-6 py-5">
        <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">{r.details}</p>

        {files.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">Supporting workings</p>
            <ul className="space-y-2">
              {files.map((f, i) => (
                <li key={i} className="flex items-center gap-3 rounded-xl border border-black/10 px-4 py-3 text-sm dark:border-white/10">
                  <span className="min-w-0 flex-1 truncate font-medium text-zinc-800 dark:text-zinc-100">{f.name}</span>
                  <span className="shrink-0 text-xs text-zinc-400">{formatBytes(f.size)}</span>
                  {(f.mime === 'application/pdf' || f.mime.startsWith('image/')) && (
                    <a href={`/api/approve-request/${token}/files/${i}`} target="_blank" rel="noopener noreferrer" className="shrink-0 font-medium text-violet-700 hover:underline dark:text-violet-300">Open</a>
                  )}
                  <a href={`/api/approve-request/${token}/files/${i}?download=1`} className="shrink-0 font-medium text-violet-700 hover:underline dark:text-violet-300">Download</a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {state === 'OPEN' ? (
          <RequestAnswerForm token={token} title={r.title} expiresAt={r.expiresAt.toISOString()} suggestedName={r.sentToName} suggestedEmail={r.sentToEmail} suggestedPhone={r.sentToPhone} />
        ) : (
          <div className="rounded-xl bg-zinc-50 p-4 text-sm text-zinc-600 dark:bg-white/5 dark:text-zinc-300">
            {(state === 'APPROVED' || state === 'REJECTED' || state === 'CHANGES') && (
              <>
                <b>{DECISION_LABEL[state as Decision]}</b>{r.approverName ? ` by ${r.approverName}` : ''}{r.decidedAt ? ` on ${fmt(r.decidedAt)} IST` : ''}.
                {r.comment && <span className="mt-2 block whitespace-pre-line">“{r.comment}”</span>}
              </>
            )}
            {state === 'EXPIRED' && <>This link has expired. Ask your Backbone account manager for a new one.</>}
            {state === 'REVOKED' && <>This request was withdrawn by the team. They may have sent you a newer one.</>}
          </div>
        )}
      </div>
    </div>,
  );
}
