'use client';

import { ExternalLink, ArrowRight, ArrowLeft, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MediaView } from '@/components/tasks/detail/MediaView';
import { splitDescription } from '@/lib/taskMedia';
import { TASK_STATUS_CONFIG, getPipelineColumns } from '@/lib/taskStatusConfig';
import type { Task, TaskHistory } from '@/types';
import type { TaskStatus } from '@prisma/client';


// ── Status selector ──────────────────────────────────────────────────────────

export function StatusSelector({ task, isAdmin, onChange }: { task: Task; isAdmin: boolean; onChange: (s: TaskStatus) => void }) {
  const columns  = getPipelineColumns();
  const curOrder = TASK_STATUS_CONFIG[task.status].order;

  if (isAdmin) {
    return (
      <select
        value={task.status}
        onChange={(e) => onChange(e.target.value as TaskStatus)}
        className="text-xs font-medium px-2 py-1 rounded-md border border-gray-200 dark:border-violet-900/40 bg-white dark:bg-surface-dark-3 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none transition-colors duration-150 cursor-pointer"
      >
        {columns.map((cfg) => (
          <option key={cfg.value} value={cfg.value}>{cfg.label}</option>
        ))}
      </select>
    );
  }

  // Non-admin: show current status badge + forward/back arrows
  const currentCfg = TASK_STATUS_CONFIG[task.status];
  const nextCfg    = columns.find((c) => c.order === curOrder + 1);
  const prevCfg    = columns.find((c) => c.order === curOrder - 1);

  return (
    <div className="flex items-center gap-1">
      {prevCfg && (
        <button
          title={`Move back to ${prevCfg.label}`}
          onClick={() => onChange(prevCfg.value)}
          className="p-1 rounded hover:bg-gray-100 dark:hover:bg-surface-dark-3 text-gray-400 hover:text-gray-600 dark:hover:text-violet-200/70 transition-colors duration-150"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
        </button>
      )}
      <span className={cn('text-xs font-medium px-2 py-1 rounded-md border', currentCfg.bgColor, currentCfg.color, currentCfg.borderColor)}>
        {currentCfg.label}
      </span>
      {nextCfg && (
        <button
          title={`Move to ${nextCfg.label}`}
          onClick={() => onChange(nextCfg.value)}
          className="p-1 rounded hover:bg-gray-100 dark:hover:bg-surface-dark-3 text-gray-400 hover:text-gray-600 dark:hover:text-violet-200/70 transition-colors duration-150"
        >
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}
      {columns.filter((c) => c.order > curOrder + 1).map((c) => (
        <button
          key={c.value}
          title={`Move to ${TASK_STATUS_CONFIG[columns.find((col) => col.order === curOrder + 1)?.value ?? 'TO_DO'].label} first.`}
          disabled
          className="p-1 rounded text-gray-300 dark:text-violet-400/35 cursor-not-allowed"
        >
          <Lock className="w-3 h-3" />
        </button>
      ))}
    </div>
  );
}

// ── Status timeline strip ─────────────────────────────────────────────────────

export const STATUS_CHANGE_ACTIONS = new Set([
  'STATUS_CHANGED', 'MOVED_TO_READY_FOR_QA', 'MOVED_TO_IN_TESTING',
  'MOVED_TO_DONE', 'MOVED_TO_VERIFIED', 'BUG_REOPENED_BY_QA',
]);

export function timeAgo(date: Date): string {
  const secs = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (secs < 60)   return 'just now';
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  return `${Math.floor(secs / 86400)}d ago`;
}

export function StatusTimeline({ task, history }: { task: Task; history: TaskHistory[] }) {
  const columns  = getPipelineColumns();
  const curOrder = TASK_STATUS_CONFIG[task.status].order;

  // Build a map: status → first history entry that moved TO that status
  const reachedMap = new Map<TaskStatus, TaskHistory>();
  for (const h of history) {
    if (STATUS_CHANGE_ACTIONS.has(h.action) && h.newRawValue) {
      const s = h.newRawValue as TaskStatus;
      if (!reachedMap.has(s)) reachedMap.set(s, h);
    }
  }

  return (
    <div className="flex items-center gap-0 py-3 overflow-x-auto">
      {columns.map((cfg, i) => {
        const reached  = reachedMap.has(cfg.value) || cfg.order < curOrder || cfg.value === task.status;
        const isCurrent = cfg.value === task.status;
        const entry    = reachedMap.get(cfg.value);
        const isInProgress = cfg.value === 'IN_PROGRESS';
        const showReopen   = isInProgress && task.itemType === 'BUG' && (task.reopenCount ?? 0) > 0;

        const tooltip = reached && entry
          ? `${cfg.label} · ${entry.actor?.name ?? 'Unknown'} · ${timeAgo(entry.createdAt)}`
          : reached
            ? `${cfg.label} · current`
            : `${cfg.label} · Not reached yet`;

        return (
          <div key={cfg.value} className="flex items-center">
            {i > 0 && (
              <div className={cn(
                'h-0.5 w-6 shrink-0',
                reached ? cfg.dotColor : 'bg-gray-200 dark:bg-surface-dark-3',
              )} />
            )}
            <div className="relative group flex items-center justify-center">
              <div className={cn(
                'w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all duration-200',
                isCurrent
                  ? `${cfg.dotColor} border-transparent animate-pulse`
                  : reached
                    ? `${cfg.dotColor} border-transparent`
                    : 'bg-white dark:bg-surface-dark-2 border-gray-300 dark:border-white/10',
              )} />
              {showReopen && (
                <span className="absolute -top-1.5 -right-1.5 bg-red-500 text-white text-[9px] font-bold rounded-full w-4 h-4 flex items-center justify-center leading-none">
                  {task.reopenCount}x
                </span>
              )}
              {/* Tooltip */}
              <div className="absolute bottom-full mb-1.5 left-1/2 -translate-x-1/2 hidden group-hover:block z-10 pointer-events-none">
                <div className="bg-gray-900 dark:bg-surface-dark-3 text-white text-[10px] rounded px-2 py-1 whitespace-nowrap shadow-lg">
                  {tooltip}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Inline select ─────────────────────────────────────────────────────────────

export function InlineSelect<T extends string>({
  value, options, onChange, className,
}: {
  value:    T;
  options:  { value: T; label: string }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className={cn(
        'text-xs font-medium px-2 py-1 rounded-md border border-gray-200 dark:border-violet-900/40 bg-white dark:bg-surface-dark-3 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none transition-colors duration-150 cursor-pointer',
        className,
      )}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

// ── Description display with auto-linkify ────────────────────────────────────

export const URL_REGEX = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/g;

function linkify(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;

  URL_REGEX.lastIndex = 0;
  while ((match = URL_REGEX.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const url = match[0];
    parts.push(
      <a
        key={match.index}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="inline-flex items-center gap-0.5 text-brand hover:text-brand-hover underline underline-offset-2 transition-colors duration-150 break-all"
      >
        {url}
        <ExternalLink className="w-3 h-3 shrink-0 inline" />
      </a>,
    );
    last = match.index + url.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** The description: text with links, and any pasted pictures or videos shown where they were placed. */
export function DescriptionDisplay({ text, onEdit }: { text: string; onEdit: () => void }) {
  return (
    <div
      onClick={onEdit}
      className="space-y-2 cursor-text hover:bg-gray-50 dark:hover:bg-surface-dark-3/60 rounded px-1 -mx-1 py-0.5 transition-colors duration-150"
    >
      {splitDescription(text).map((p, i) => p.type === 'media'
        ? <MediaView key={`${i}-${p.id}`} kind={p.kind} id={p.id} />
        : p.text.trim() === '' ? null : (
          <p key={i} className="text-sm text-gray-700 dark:text-violet-200/70 whitespace-pre-wrap leading-relaxed">{linkify(p.text.replace(/^\n+|\n+$/g, ''))}</p>
        ))}
    </div>
  );
}
