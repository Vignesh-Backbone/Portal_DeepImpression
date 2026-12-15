import { cn } from '@/lib/utils';
import type { LeaveBalanceItem } from '@/hooks/useLeaves';

// ── Skeleton ──────────────────────────────────────────────────────────────────

export function LeaveBalanceCardsSkeleton() {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-4 animate-pulse">
          <div className="w-20 h-3 bg-gray-200 dark:bg-surface-dark-3 rounded mb-3" />
          <div className="w-10 h-8 bg-gray-200 dark:bg-surface-dark-3 rounded mb-2" />
          <div className="w-24 h-3 bg-gray-100 dark:bg-surface-dark-3 rounded mt-2" />
        </div>
      ))}
    </div>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

function Card({ label, value, of, note, tone }: { label: string; value: number; of?: number; note: string; tone: string }) {
  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 p-4 hover:border-violet-200 dark:hover:border-violet-500 transition-colors duration-150">
      <p className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-2">{label}</p>
      <p className={cn('text-2xl font-semibold tabular-nums', tone)}>{value}{of !== undefined && <span className="text-sm font-normal text-gray-400 dark:text-violet-300/45"> / {of}</span>}</p>
      <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-1.5">{note}</p>
    </div>
  );
}

export function LeaveBalanceCards({ balance }: { balance?: LeaveBalanceItem }) {
  if (!balance) return null;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {balance.pools.map((p) => (
          <Card key={p.type} label={`${p.label} (${p.short})`} value={p.available} of={p.allowance} tone="text-brand"
            note={balance.startsOn ? 'Opens on 1 January 2027' : p.used > 0 ? `${days(p.used)} taken${p.unpaid > 0 ? `, ${days(p.unpaid)} unpaid` : ''}` : 'None taken yet'} />
        ))}
        <Card label="Unpaid (LOP)" value={balance.unpaid} tone={balance.unpaid > 0 ? 'text-status-absent' : 'text-gray-900 dark:text-white'}
          note="Days beyond a balance, and loss-of-pay leave" />
      </div>
      <p className="text-xs text-gray-400 dark:text-violet-300/45">
        {balance.startsOn
          ? `These balances open on 1 January ${balance.year}: Casual, Sick and Privilege Leave cannot be taken before then (only Loss of Pay).`
          : `Leave year January to December ${balance.year}.`}
        {' '}Each kind of leave uses only its own balance; days beyond it are unpaid. Balances reset on 1 January.
      </p>
    </div>
  );
}
