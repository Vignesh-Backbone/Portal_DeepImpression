'use client';

import { Suspense, useEffect, useState, useCallback, useMemo } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useUIStore } from '@/store/useUIStore';
import { useTasks, type TaskFilters, type GroupBy } from '@/hooks/useTasks';
import { KanbanBoard }            from '@/components/tasks/KanbanBoard';
import { ListView }               from '@/components/tasks/ListView';
import { isOpen } from '@/lib/taskGrid';
import { TeamGrid }               from '@/components/tasks/TeamGrid';
import { TaskToolbar, type ViewMode } from '@/components/tasks/TaskToolbar';
import { TaskDetailPanel }        from '@/components/tasks/TaskDetailPanel';
import { TaskForm }               from '@/components/tasks/TaskForm';
import { ProjectForm }            from '@/components/tasks/ProjectForm';
import { ItemTypeSelector }       from '@/components/tasks/ItemTypeSelector';
import { PageLoader }             from '@/components/shared/PageLoader';
import { ReassignBanner }         from '@/components/tasks/ReassignBanner';
import type { Task } from '@/types';
import type { TaskStatus } from '@prisma/client';

const BugReportForm = dynamic(
  () => import('@/components/tasks/BugReportForm').then((m) => m.BugReportForm),
  { ssr: false, loading: () => <PageLoader /> },
);

const LS_VIEW    = 'tp-tasks-view';
const LS_PROJECT = 'tp-tasks-project';
/** The board opens on the person's own tasks (Vineeth, 15 Dec 2026); "Team Tasks" shows the rest they may see. */
const LS_MINE    = 'tp-tasks-mine';

// ── Inner component — uses useSearchParams (must be inside Suspense) ──────────

function TasksInner() {
  const searchParams = useSearchParams();
  const nav          = useRouter();
  const { setPageTitle } = useUIStore();

  const [view, setView] = useState<ViewMode>(() => {
    if (searchParams?.get('col')) return 'board';
    if (typeof window !== 'undefined') return (localStorage.getItem(LS_VIEW) as ViewMode) ?? 'board';
    return 'board';
  });

  // Links from the dashboard: ?mine=1, ?due=overdue|this_week, ?col=<stage> (scrolls the board there)
  const linkMine = searchParams?.get('mine') === '1';
  const linkDue  = searchParams?.get('due');
  const linkCol  = searchParams?.get('col') as TaskStatus | null;

  const [filters, setFilters] = useState<TaskFilters>(() => {
    if (linkMine || linkDue === 'overdue' || linkDue === 'this_week') {
      return {
        ...(linkMine ? { myTasks: true } : {}),
        ...(linkDue === 'overdue' || linkDue === 'this_week' ? { dueRange: linkDue } : {}),
      };
    }
    if (typeof window !== 'undefined') {
      const pid = localStorage.getItem(LS_PROJECT);
      const mine = localStorage.getItem(LS_MINE) !== '0';
      return { ...(pid ? { projectId: pid } : {}), ...(mine ? { myTasks: true } : {}) };
    }
    return { myTasks: true };
  });

  const [selectedTaskId,    setSelectedTaskId]    = useState<string | null>(searchParams?.get('task') ?? null);
  const [showItemSelector,  setShowItemSelector]  = useState(false);
  const [showTaskForm,      setShowTaskForm]      = useState(false);
  const [showBugForm,       setShowBugForm]       = useState(false);
  const [showProjectForm,   setShowProjectForm]   = useState(false);
  const [defaultStatus,     setDefaultStatus]     = useState<TaskStatus>('TO_DO');
  const [groupBy,           setGroupBy]           = useState<GroupBy>('none');

  const { data: allTasks = [], isLoading } = useTasks(filters);
  const [momOnly, setMomOnly] = useState(false);
  const momCount = useMemo(() => allTasks.filter((t) => t.momId && isOpen(t)).length, [allTasks]);
  const tasks = useMemo(() => (momOnly ? allTasks.filter((t) => t.momId) : allTasks), [allTasks, momOnly]);

  useEffect(() => { setPageTitle('Task Board'); }, [setPageTitle]);

  const handleViewChange = useCallback((v: ViewMode) => {
    setView(v);
    localStorage.setItem(LS_VIEW, v);
  }, []);

  const handleFilters = useCallback((f: TaskFilters) => {
    setFilters(f);
    if (f.projectId) localStorage.setItem(LS_PROJECT, f.projectId);
    else             localStorage.removeItem(LS_PROJECT);
    localStorage.setItem(LS_MINE, f.myTasks ? '1' : '0');
  }, []);

  const handleOpenTask = useCallback((task: Task) => {
    setSelectedTaskId(task.id);
    nav.push(`/tasks?task=${task.id}`, { scroll: false });
  }, [nav]);

  const handleClosePanel = useCallback(() => {
    setSelectedTaskId(null);
    nav.push('/tasks', { scroll: false });
  }, [nav]);

  const handleAddTask = useCallback((status: TaskStatus) => {
    setDefaultStatus(status);
    setShowItemSelector(true);
  }, []);

  function handleItemTypeSelect(type: 'TASK' | 'BUG') {
    setShowItemSelector(false);
    if (type === 'TASK') setShowTaskForm(true);
    else                 setShowBugForm(true);
  }

  return (
    <div className="flex flex-col h-full">
      <ReassignBanner />
      <TaskToolbar
        view={view}
        onViewChange={handleViewChange}
        filters={filters}
        onFilters={handleFilters}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        onNewItem={() => setShowItemSelector(true)}
        onNewProject={() => setShowProjectForm(true)}
        momOnly={momOnly}
        onMomOnly={setMomOnly}
        momCount={momCount}
      />

      {isLoading ? (
        <PageLoader />
      ) : view === 'board' ? (
        <KanbanBoard
          tasks={tasks}
          filters={filters}
          groupBy={groupBy}
          onOpen={handleOpenTask}
          onAddTask={handleAddTask}
          focusStatus={linkCol}
        />
      ) : view === 'team' ? (
        <TeamGrid tasks={tasks} onOpen={handleOpenTask} />
      ) : (
        <ListView tasks={tasks} onOpen={handleOpenTask} />
      )}

      {selectedTaskId && (
        <TaskDetailPanel taskId={selectedTaskId} onClose={handleClosePanel} />
      )}

      {showItemSelector && (
        <ItemTypeSelector
          onSelect={handleItemTypeSelect}
          onClose={() => setShowItemSelector(false)}
        />
      )}

      {showTaskForm && (
        <TaskForm
          defaultStatus={defaultStatus as 'TO_DO' | 'IN_PROGRESS' | 'INTERNAL_REVIEW' | 'CLIENT_REVIEW' | 'DONE' | 'CLOSED'}
          defaultProjectId={filters.projectId}
          onClose={() => setShowTaskForm(false)}
        />
      )}

      {showBugForm && (
        <BugReportForm
          defaultStatus={defaultStatus}
          defaultProjectId={filters.projectId}
          onClose={() => setShowBugForm(false)}
        />
      )}

      {showProjectForm && (
        <ProjectForm onClose={() => setShowProjectForm(false)} />
      )}
    </div>
  );
}

// ── Page — wraps inner in Suspense (required by Next.js for useSearchParams) ──

export default function TasksPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <TasksInner />
    </Suspense>
  );
}
