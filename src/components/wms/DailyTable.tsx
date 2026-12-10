import { CHANNELS, dailySummary, type DailyDispatch } from '@/lib/wms/pool';

const n = (v: number) => v.toLocaleString('en-IN');
const day = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' }) : d);

/** The daily dispatch tracker: one row per day, units and orders for Easy Ship, Website and CRED. Shows the last `days` days that have an entry. */
export function DailyTable({ dispatches, days = 31, channels = Object.keys(CHANNELS) }: { dispatches: DailyDispatch[]; days?: number; channels?: string[] }) {
  const rows = dailySummary(dispatches.filter((d) => channels.includes(d.channel))).slice(0, days);
  if (!rows.length) return <p className="rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-violet-200">No daily dispatches recorded yet.</p>;
  const total = (c: string) => rows.reduce((t, r) => t + (r.channels[c]?.units ?? 0), 0);
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3">
      <table className="w-full min-w-[560px] text-sm">
        <thead><tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500 dark:border-violet-900/40 dark:text-violet-300/55">
          <th className="px-4 py-2 font-medium">Day</th>{channels.map((c) => <th key={c} className="px-4 py-2 text-right font-medium">{c}</th>)}<th className="px-4 py-2 text-right font-medium">Total units</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.date} className="border-b border-gray-100 last:border-0 dark:border-violet-900/20">
              <td className="whitespace-nowrap px-4 py-2.5 text-gray-900 dark:text-white">{day(r.date)}</td>
              {channels.map((c) => { const x = r.channels[c]; return <td key={c} className="px-4 py-2.5 text-right text-gray-700 dark:text-violet-200">{x ? <><span className="font-medium text-gray-900 dark:text-white">{n(x.units)}</span>{x.orders > 0 && <span className="block text-xs text-gray-500 dark:text-violet-300/55">{n(x.orders)} order{x.orders > 1 ? 's' : ''}</span>}</> : '–'}</td>; })}
              <td className="px-4 py-2.5 text-right font-semibold text-gray-900 dark:text-white">{n(r.units)}</td>
            </tr>
          ))}
          <tr className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500 dark:bg-white/[0.03] dark:text-violet-300/55">
            <td className="px-4 py-2">Total ({rows.length} day{rows.length > 1 ? 's' : ''})</td>{channels.map((c) => <td key={c} className="px-4 py-2 text-right font-semibold text-gray-900 dark:text-white">{n(total(c))}</td>)}<td className="px-4 py-2 text-right font-semibold text-gray-900 dark:text-white">{n(rows.reduce((t, r) => t + r.units, 0))}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
