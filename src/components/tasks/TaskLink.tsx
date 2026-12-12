'use client';

import type { ReactNode } from 'react';
import { useTaskPanelStore } from '@/store/useTaskPanelStore';

/**
 * A link to a task that opens it in the side panel on the current page.
 * Cmd/Ctrl/middle click still opens the Task Board in a new tab.
 */
export function TaskLink({ taskId, className, title, children }: { taskId: string; className?: string; title?: string; children: ReactNode }) {
  const openTask = useTaskPanelStore((s) => s.openTask);
  return (
    <a
      href={`/tasks?task=${taskId}`}
      title={title}
      className={className}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        openTask(taskId);
      }}
    >
      {children}
    </a>
  );
}
