import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { clientViewer } from '@/lib/clientPortal/access';
import { ITEM_STATE_TEXT, type ItemState } from '@/lib/meetings';
import { withTaskStates } from '@/lib/meetingsServer';
import { Frame, Message } from '../Frame';

export const dynamic = 'force-dynamic';

const TONE: Record<ItemState, string> = { DONE: 'bg-emerald-50 text-emerald-700', IN_PROGRESS: 'bg-sky-50 text-sky-800', OPEN: 'bg-amber-50 text-amber-800', NO_TASK: 'bg-gray-100 text-gray-600' };
const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** The minutes of this brand's meetings with Backbone, and where every action point stands. Only meetings shared with the brand. */
export default async function ClientMeetingsPage(props: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await props.searchParams;
  const { viewer, error } = await clientViewer(as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. A client's account lead or an admin can preview it from that client's profile." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;

  const rows = await prisma.meeting.findMany({ where: { clientId: viewer.client.id, kind: 'CLIENT', showClient: true }, orderBy: [{ startAt: 'desc' }, { createdAt: 'desc' }], take: 100 });
  const items = await withTaskStates(rows);
  const all = items.flat(), done = all.filter((i) => i.state === 'DONE').length;

  return (
    <Frame viewer={viewer} at="meetings">
      <h1 className="text-2xl font-semibold text-[#2B246D]">Meetings and action points</h1>
      <p className="mt-1 text-sm text-gray-600">The minutes of every meeting with your Backbone team, and whether each agreed action is done. Updated as the work moves.</p>
      <div className="mt-6 grid grid-cols-3 gap-3">
        {([['Meetings', rows.length], ['Action points', all.length], ['Done', all.length ? `${done} of ${all.length}` : '0']] as [string, string | number][]).map(([l, v]) => (
          <div key={l} className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-[11px] uppercase tracking-wider text-gray-500">{l}</p><p className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">{v}</p></div>
        ))}
      </div>
      {!rows.length ? <p className="mt-6 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">The minutes of your meetings with Backbone will show here after each meeting.</p> : (
        <div className="mt-6 flex flex-col gap-4">
          {rows.map((m, n) => (
            <section key={m.id} className="rounded-xl border border-gray-200 bg-white p-5">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2 className="text-base font-semibold text-gray-900">{m.title}</h2>
                <span className="ml-auto text-xs text-gray-500">{day(m.startAt ?? m.createdAt)}{m.minutes ? ` · ${m.minutes} min` : ''}</span>
              </div>
              {m.summary ? <p className="mt-2 whitespace-pre-line text-sm text-gray-700">{m.summary.length > 3000 ? `${m.summary.slice(0, 3000)}…` : m.summary}</p> : null}
              {items[n].length ? (
                <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-100">
                  {items[n].map((i, k) => (
                    <li key={k} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[i.state]}`}>{i.state === 'NO_TASK' ? 'Noted' : ITEM_STATE_TEXT[i.state]}</span>
                      <span className="min-w-[200px] flex-1 text-gray-800">{i.text}</span>
                      {i.owner ? <span className="text-xs text-gray-500">{i.owner}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>
      )}
    </Frame>
  );
}
