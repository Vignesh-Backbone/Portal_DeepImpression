'use client';

import { Suspense, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { TaskDetailPanel } from './TaskDetailPanel';
import { MyTasksSheet } from './MyTasksSheet';
import { useTaskPanelStore } from '@/store/useTaskPanelStore';

/** Shows the "My open tasks" sheet and a task's panel over whatever page is open. */
export function GlobalTaskPanel() {
  const pathname = usePathname();
  const { taskId, list, closeTask, closeList } = useTaskPanelStore();

  // Leaving the page closes both
  useEffect(() => { closeTask(); closeList(); }, [pathname, closeTask, closeList]);

  return (
    <>
      {list && <MyTasksSheet due={list.due} onClose={closeList} />}
      {taskId && (
        <Suspense fallback={null}>
          <TaskDetailPanel taskId={taskId} onClose={closeTask} />
        </Suspense>
      )}
    </>
  );
}
