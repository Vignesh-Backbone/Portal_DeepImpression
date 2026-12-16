'use client';

import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import { X, MessageSquare, Loader2, Pencil, Check, ExternalLink, Bug, CheckCircle, XCircle, ShieldCheck, Globe, ArrowRight, ArrowLeft, Lock, RotateCcw, GitBranch, AlertTriangle, Plus, Trash2, Link2, Timer } from 'lucide-react';
import { FocusMode } from '@/components/tasks/FocusMode';
import { ClientApprovalLinks } from '@/components/tasks/ClientApprovalLinks';
import { BugDetailsSection } from '@/components/tasks/detail/BugDetailsSection';
import { cn, formatDate } from '@/lib/utils';
import { PRIORITY_LEVELS } from '@/lib/constants';
import { TASK_STATUS_CONFIG, getPipelineColumns, isValidTransition } from '@/lib/taskStatusConfig';
import { isTaskBlocked, wouldCreateCycle } from '@/lib/dependencies';
import { TEAM_CONFIG } from '@/lib/teamConfig';
import { useTask, useUpdateTask, useAddComment, useDeleteComment, useEmployeeList, useTaskHistory, useVerifyBug, useTasks, type CommentInput } from '@/hooks/useTasks';
import { useClients } from '@/hooks/useClients';
import { useProjects } from '@/hooks/useProjects';
import { UserAvatar } from '@/components/shared/UserAvatar';
import { useAuth } from '@/hooks/useAuth';
import dynamic from 'next/dynamic';
import type { Task, TaskComment, TaskHistory } from '@/types';
import type { TaskStatus, Priority, BugSeverity, Team } from '@prisma/client';
import { ActualEffortModal } from './ActualEffortModal';
import { TaskPeopleSection, ShareTaskButton } from './TaskPeopleSection';
import { ReassignRequest } from './ReassignRequest';
import { TaskCredentials } from '@/components/vault/TaskCredentials';
import { modeOf } from '@/lib/taskAssignment';
import { DoneTaskModal } from './DoneTaskModal';
import { CloseConfirmDialog } from './CloseConfirmDialog';
import { ReopenBugDialog } from './ReopenBugDialog';
import { ActivityFeed } from './ActivityFeed';
import { EffortInput, type EffortValue } from './EffortInput';
import { formatEffort, formatVariance, fromTotalMinutes, toTotalMinutes } from '@/lib/effortUtils';
import { SEVERITY_CONFIG, BROWSER_OPTIONS, OS_OPTIONS, DEVICE_OPTIONS } from '@/lib/bugUtils';
import { StatusSelector, StatusTimeline, InlineSelect } from '@/components/tasks/detail/PanelParts';
import { DescriptionField } from '@/components/tasks/detail/DescriptionField';

const CommentEditor = dynamic(
  () => import('./CommentEditor').then((m) => m.CommentEditor),
  { ssr: false, loading: () => <div className="h-20 animate-pulse bg-gray-100 dark:bg-surface-dark-3 rounded-lg" /> },
);

const TiptapViewerDynamic = dynamic(
  () => import('@/components/communication/TiptapViewer').then((m) => m.TiptapViewer),
  { ssr: false },
);

// ── Panel ─────────────────────────────────────────────────────────────────────

interface TaskDetailPanelProps {
  taskId:  string | null;
  onClose: () => void;
}

export function TaskDetailPanel({ taskId, onClose }: TaskDetailPanelProps) {
  const [focusOpen, setFocusOpen] = useState(false);
  const [editingTitle,       setEditingTitle]       = useState(false);
  const [titleDraft,         setTitleDraft]         = useState('');
  const [liveComments,       setLiveComments]       = useState<TaskComment[]>([]);
  const [highlightId,        setHighlightId]        = useState<string | null>(null);
  const [pendingDoneStatus,  setPendingDoneStatus]  = useState<TaskStatus | null>(null);
  const [pendingCloseOpen,   setPendingCloseOpen]   = useState(false);
  const [confirmReopen,      setConfirmReopen]      = useState(false);
  const [editingEstimated,   setEditingEstimated]   = useState(false);
  const [editingActual,      setEditingActual]      = useState(false);
  const [effortDraft,        setEffortDraft]        = useState<EffortValue>({ hours: 0, minutes: 0 });
  const commentsEndRef = useRef<HTMLDivElement>(null);

  const searchParams = useSearchParams();
  const targetCommentId = searchParams?.get('comment') ?? null;

  const { user, isAdmin } = useAuth();
  const { data: task, isLoading } = useTask(taskId);
  const { data: history = [] }    = useTaskHistory(taskId);
  const updateTask    = useUpdateTask();
  const verifyBug     = useVerifyBug();
  const addComment    = useAddComment(taskId ?? '');
  const deleteComment = useDeleteComment(taskId ?? '');
  const { data: employees = [] } = useEmployeeList();
  const { data: clients = [] }    = useClients();
  const { data: projects = [] } = useProjects(task?.clientId ?? undefined);
  const { data: allProjects = [] } = useProjects(); // unscoped — used to pick a default project when reassigning client
  // Dependencies can reasonably span clients/projects (e.g. a Dev task
  // waiting on a Marketing brief), so the candidate pool is workspace-wide.
  const { data: allTasks = [] }  = useTasks({});
  const [addingDepId, setAddingDepId] = useState('');
  const [addingLink,  setAddingLink]  = useState<{ label: string; url: string }>({ label: '', url: '' });

  // Sync live comments from task data
  useEffect(() => {
    if (task?.comments) setLiveComments(task.comments);
  }, [task?.comments]);

  // Scroll to target comment from URL
  useEffect(() => {
    if (targetCommentId && liveComments.length > 0) {
      setHighlightId(targetCommentId);
      setTimeout(() => setHighlightId(null), 1500);
    }
  }, [targetCommentId, liveComments.length]);

  // Supabase Realtime subscription for live comments
  useEffect(() => {
    if (!taskId) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let channel: any = null;

    async function subscribe() {
      try {
        const { getSupabaseClient } = await import('@/lib/supabase');
        const supabase = getSupabaseClient();
        channel = supabase
          .channel(`comments:${taskId}`)
          .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'Comment', filter: `taskId=eq.${taskId}` },
            (payload: { new: Record<string, unknown> }) => {
              const n = payload.new;
              // Only add if not from current user (current user already sees it optimistically)
              if (n.authorId !== user?.id) {
                const newComment: TaskComment = {
                  id:        n.id as string,
                  taskId:    n.taskId as string,
                  authorId:  n.authorId as string,
                  body:      n.body as Record<string, unknown>,
                  bodyText:  n.bodyText as string,
                  deletedAt: null,
                  createdAt: new Date(n.createdAt as string),
                  updatedAt: new Date(n.updatedAt as string),
                };
                setLiveComments((prev) => [...prev, newComment]);
              }
            },
          )
          .subscribe();
      } catch {
        // Supabase realtime optional
      }
    }

    subscribe();
    return () => { channel?.unsubscribe?.(); };
  }, [taskId, user?.id]);

  if (!taskId) return null;

  function handleUpdate(patch: Partial<Task>) {
    if (!task) return;
    updateTask.mutate({ id: task.id, ...patch } as Parameters<typeof updateTask.mutate>[0]);
  }

  function handleClientChange(newClientId: string) {
    if (!task) return;
    // The task's current project (if any) belongs to the old client, so it no
    // longer applies — fall back to the new client's first project, or none.
    const candidate = allProjects.find((p) => p.clientId === newClientId);
    handleUpdate({ clientId: newClientId, projectId: candidate?.id ?? null } as unknown as Partial<Task>);
  }

  function handleStatusChange(newStatus: TaskStatus) {
    if (!task) return;

    if (newStatus === 'IN_PROGRESS' && !isAdmin && isTaskBlocked(task, allTasks)) {
      toast.error('This task is blocked by an unfinished dependency and cannot move to In Progress.');
      return;
    }

    // Validate transition for non-admins
    const check = isValidTransition(task.status, newStatus, task.itemType, isAdmin);
    if (!check.valid) {
      toast.error(check.reason ?? 'Cannot skip stages.');
      return;
    }

    if (newStatus === 'DONE') {
      setPendingDoneStatus(newStatus);
      return;
    }
    if (newStatus === 'CLOSED') {
      setPendingCloseOpen(true);
      return;
    }
    handleUpdate({ status: newStatus } as Partial<Task>);
  }

  function handleDoneConfirm(actualMinutes: number, completionNote: string, fixedInVersion?: string) {
    if (!task || !pendingDoneStatus) return;
    updateTask.mutate(
      {
        id: task.id, status: pendingDoneStatus, actualMinutes,
        ...(completionNote ? { completionNote } : {}),
        ...(fixedInVersion ? { fixedInVersion } : {}),
      } as Parameters<typeof updateTask.mutate>[0],
      { onSuccess: () => { setPendingDoneStatus(null); toast.success(task.itemType === 'BUG' ? 'Bug marked as Verified. Fix confirmed ✓' : 'Task marked as Done. Great work! 🎉'); } },
    );
  }

  function startEditEffort(field: 'estimated' | 'actual') {
    if (!task) return;
    const mins = field === 'estimated' ? (task.estimatedMinutes ?? 0) : (task.actualMinutes ?? 0);
    setEffortDraft(fromTotalMinutes(mins));
    if (field === 'estimated') { setEditingEstimated(true); setEditingActual(false); }
    else                       { setEditingActual(true);    setEditingEstimated(false); }
  }

  function saveEffort(field: 'estimated' | 'actual') {
    if (!task) return;
    const total = toTotalMinutes(effortDraft.hours, effortDraft.minutes);
    if (total < 1) return;
    if (field === 'estimated') {
      handleUpdate({ estimatedMinutes: total } as Partial<Task>);
      setEditingEstimated(false);
    } else {
      handleUpdate({ actualMinutes: total } as Partial<Task>);
      setEditingActual(false);
    }
  }

  function cancelEffortEdit() {
    setEditingEstimated(false);
    setEditingActual(false);
  }

  function handleTitleSave() {
    if (titleDraft.trim() && titleDraft !== task?.title) {
      handleUpdate({ title: titleDraft.trim() } as Partial<Task>);
    }
    setEditingTitle(false);
  }

  function handlePostComment(body: Record<string, unknown>, bodyText: string, mentionIds: string[]) {
    const input: CommentInput = { body, bodyText, mentionedUserIds: mentionIds };
    addComment.mutate(input, {
      onSuccess: (newComment) => {
        setLiveComments((prev) => [...prev, newComment]);
        setTimeout(() => commentsEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
      },
    });
  }

  function handleAddDependency() {
    if (!task || !addingDepId) return;
    if (wouldCreateCycle(task.id, addingDepId, allTasks)) {
      toast.error('Adding this dependency would create a cycle.');
      return;
    }
    const next = [...new Set([...(task.dependsOn ?? []), addingDepId])];
    handleUpdate({ dependsOn: next } as Partial<Task>);
    setAddingDepId('');
  }

  function handleRemoveDependency(depId: string) {
    if (!task) return;
    handleUpdate({ dependsOn: (task.dependsOn ?? []).filter((id) => id !== depId) } as Partial<Task>);
  }

  function handleAddLink() {
    if (!task || !addingLink.label.trim() || !addingLink.url.trim()) return;
    const next = [...(task.deliverableLinks ?? []), { label: addingLink.label.trim(), url: addingLink.url.trim() }];
    handleUpdate({ deliverableLinks: next } as Partial<Task>);
    setAddingLink({ label: '', url: '' });
  }

  function handleRemoveLink(index: number) {
    if (!task) return;
    handleUpdate({ deliverableLinks: (task.deliverableLinks ?? []).filter((_, i) => i !== index) } as Partial<Task>);
  }

  return (
    <>
      <div className="fixed inset-0 bg-black/20 dark:bg-black/40 z-40" onClick={onClose} />

      <div className="fixed right-0 top-0 bottom-0 w-full max-w-[480px] bg-white dark:bg-surface-dark-2 border-l border-gray-200 dark:border-violet-900/40 z-50 flex flex-col shadow-2xl">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-violet-900/30 shrink-0">
          <span className="text-xs font-medium text-gray-400 dark:text-violet-300/45 font-mono">
            {task?.humanId ?? '—'}
          </span>
          <div className="flex items-center gap-1">
            {task && !['DONE', 'CLOSED'].includes(task.status) && (
              <button
                onClick={() => setFocusOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-brand/30 bg-brand/5 px-3 py-1 text-xs font-semibold text-brand transition-colors hover:bg-brand/10 active:scale-[0.98]"
              >
                <Timer className="w-3.5 h-3.5" /> Focus on this{(task?.focusMinutes ?? 0) > 0 && <span className="ml-1 rounded-full bg-brand/10 px-1.5 text-[10px] font-semibold text-brand">{formatEffort(task!.focusMinutes!)} so far</span>}
              </button>
            )}
            <button onClick={onClose} className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-colors duration-150 active:scale-[0.98]">
              <X className="w-4 h-4 text-gray-500 dark:text-violet-300/55" />
            </button>
          </div>
          {task && <FocusMode open={focusOpen} onClose={() => setFocusOpen(false)} title={task.title} humanId={task.humanId} taskId={task.status === 'CLOSED' ? undefined : task.id} />}
        </div>

        {isLoading || !task ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-brand" />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto custom-scrollbar">
            <div className="px-5 py-4 space-y-5">

              {/* Title */}
              {editingTitle ? (
                <input
                  autoFocus
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={handleTitleSave}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleTitleSave(); if (e.key === 'Escape') setEditingTitle(false); }}
                  className="w-full text-lg font-semibold text-gray-900 dark:text-white bg-transparent border-b-2 border-brand focus:outline-none pb-1"
                />
              ) : (
                <h2
                  className="text-lg font-semibold text-gray-900 dark:text-white cursor-text hover:bg-gray-50 dark:hover:bg-surface-dark-3 rounded px-1 -mx-1 py-0.5 transition-colors duration-150"
                  onClick={() => { setTitleDraft(task.title); setEditingTitle(true); }}
                >
                  {task.title}
                </h2>
              )}

              {/* Meta row */}
              <div className="flex flex-wrap items-center gap-2">
                <StatusSelector task={task} isAdmin={isAdmin} onChange={handleStatusChange} />
                <InlineSelect<Priority>
                  value={task.priority}
                  options={PRIORITY_LEVELS.map((p) => ({ value: p.value as Priority, label: p.label }))}
                  onChange={(v) => handleUpdate({ priority: v } as Partial<Task>)}
                />
                {task.project && (
                  <span className="text-xs font-medium px-2 py-1 rounded-md bg-brand/10 text-brand">
                    {task.project.name}
                  </span>
                )}
              </div>

              {/* Reopen button — bugs in VERIFIED or CLOSED */}
              {task.itemType === 'BUG' && (task.status === 'VERIFIED' || task.status === 'CLOSED') && (
                <button
                  onClick={() => setConfirmReopen(true)}
                  className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-red-600 dark:text-red-400 border border-red-300 dark:border-red-700 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors duration-150"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reopen Bug
                </button>
              )}

              {/* Status timeline strip */}
              <StatusTimeline task={task} history={history} />

              {/* Properties grid */}
              <div className="grid grid-cols-2 gap-3 text-sm group">
                {modeOf(task) === 'SINGLE' ? (
                  <div>
                    <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">Assignee</p>
                    <select
                      value={task.assigneeId ?? ''}
                      onChange={(e) => {
                        const id = e.target.value || null, name = employees.find((x) => x.id === id)?.name;
                        updateTask.mutate({ id: task.id, assigneeId: id } as Parameters<typeof updateTask.mutate>[0], { onSuccess: () => toast.success(name ? `Assigned to ${name}` : 'Now unassigned') });
                      }}
                      className="w-full text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none"
                    >
                      <option value="">Unassigned</option>
                      {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                    {(isAdmin || task.reporterId === user?.id) && <ShareTaskButton task={task} />}
                  </div>
                ) : (
                  <TaskPeopleSection task={task} viewerId={user?.id} canManage={isAdmin || task.reporterId === user?.id} />
                )}
                {task.assigneeId && task.assigneeId === user?.id && task.reporterId !== user?.id && !isAdmin ? <ReassignRequest taskId={task.id} /> : null}
                <TaskCredentials taskId={task.id} isAdmin={isAdmin} />
                <div>
                  <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">Reporter</p>
                  <div className="flex items-center gap-1.5 mt-1">
                    <UserAvatar name={task.reporter?.name} avatarUrl={task.reporter?.avatarUrl} size="sm" />
                    <span className="text-xs text-gray-700 dark:text-violet-200/70">{task.reporter?.name ?? '—'}</span>
                  </div>
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">Due Date</p>
                  <input
                    type="date"
                    value={task.dueDate ? new Date(task.dueDate).toISOString().split('T')[0] : ''}
                    onChange={(e) => handleUpdate({ dueDate: e.target.value || null } as Partial<Task>)}
                    className="text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none dark:[color-scheme:dark]"
                  />
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">Created</p>
                  <p className="text-xs text-gray-500 dark:text-violet-300/55 mt-1">{formatDate(task.createdAt)}</p>
                </div>
              </div>

              {/* ── Agency work-management: Client / Project / Team ── */}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">Client</p>
                  <select
                    value={task.clientId}
                    onChange={(e) => handleClientChange(e.target.value)}
                    className="w-full text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none"
                  >
                    {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">Project</p>
                  <select
                    value={task.projectId ?? ''}
                    onChange={(e) => handleUpdate({ projectId: e.target.value || null } as unknown as Partial<Task>)}
                    className="w-full text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none disabled:opacity-50"
                  >
                    <option value="">No project</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">Team</p>
                  <select
                    value={task.team ?? ''}
                    onChange={(e) => handleUpdate({ team: (e.target.value || null) } as unknown as Partial<Task>)}
                    className="w-full text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none"
                  >
                    <option value="">No team</option>
                    {(['DESIGN', 'KEY_ACCOUNTS', 'OPS', 'WAREHOUSE', 'ADS'] as Team[]).map((t) => (
                      <option key={t} value={t}>{TEAM_CONFIG[t].label}</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end gap-4">
                  <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-violet-200/70 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={task.isGate}
                      onChange={(e) => handleUpdate({ isGate: e.target.checked } as unknown as Partial<Task>)}
                      className="rounded border-gray-300 dark:border-white/10 text-brand focus:ring-brand"
                    />
                    Gate task
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-violet-200/70 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={task.isPrivate}
                      onChange={(e) => handleUpdate({ isPrivate: e.target.checked } as unknown as Partial<Task>)}
                      className="rounded border-gray-300 dark:border-white/10 text-brand focus:ring-brand"
                    />
                    <Lock className="w-3 h-3" /> Private
                  </label>
                </div>
              </div>

              {/* ── Dependencies ── */}
              <div>
                <div className="flex items-center gap-1.5 mb-2">
                  <GitBranch className="w-3.5 h-3.5 text-gray-400 dark:text-violet-300/45" />
                  <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider">Depends on</p>
                  {isTaskBlocked(task, allTasks) && (
                    <span className="flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-500/15 text-red-600 dark:text-red-400 ml-1">
                      <AlertTriangle className="w-3 h-3" /> Blocked
                    </span>
                  )}
                </div>

                <div className="space-y-1.5 mb-2">
                  {(task.dependsOn ?? []).map((depId) => {
                    const dep = allTasks.find((t) => t.id === depId);
                    const depCfg = dep ? TASK_STATUS_CONFIG[dep.status] : null;
                    return (
                      <div key={depId} className="flex items-center gap-2 text-xs bg-gray-50 dark:bg-surface-dark-3 rounded-md px-2 py-1.5">
                        {depCfg && <span className={cn('w-2 h-2 rounded-full shrink-0', depCfg.dotColor)} />}
                        <span className="font-mono text-gray-400 dark:text-violet-400/60 shrink-0">{dep?.humanId ?? depId}</span>
                        <span className="flex-1 truncate text-gray-700 dark:text-violet-200/70">{dep?.title ?? 'Unknown task'}</span>
                        <button onClick={() => handleRemoveDependency(depId)} className="p-0.5 text-gray-400 hover:text-status-absent transition-colors duration-150">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                  {(task.dependsOn ?? []).length === 0 && (
                    <p className="text-xs text-gray-400 dark:text-violet-300/45 italic">No dependencies.</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    value={addingDepId}
                    onChange={(e) => setAddingDepId(e.target.value)}
                    className="flex-1 text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none"
                  >
                    <option value="">Add a dependency…</option>
                    {allTasks
                      .filter((t) => t.id !== task.id && !(task.dependsOn ?? []).includes(t.id))
                      .map((t) => <option key={t.id} value={t.id}>{t.humanId} — {t.title}</option>)}
                  </select>
                  <button
                    onClick={handleAddDependency}
                    disabled={!addingDepId}
                    className="p-1.5 rounded-md bg-brand text-white hover:bg-brand-hover transition-colors duration-150 disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {(() => {
                  const blockedBy = allTasks.filter((t) => (t.dependsOn ?? []).includes(task.id));
                  if (blockedBy.length === 0) return null;
                  return (
                    <div className="mt-3">
                      <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1.5">Blocks</p>
                      <div className="space-y-1">
                        {blockedBy.map((t) => (
                          <p key={t.id} className="text-xs text-gray-500 dark:text-violet-300/55">
                            <span className="font-mono text-gray-400 dark:text-violet-400/60">{t.humanId}</span> — {t.title}
                          </p>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* ── Deliverable links ── */}
              <div>
                <div className="flex items-center gap-1.5 mb-2">
                  <Link2 className="w-3.5 h-3.5 text-gray-400 dark:text-violet-300/45" />
                  <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider">Deliverable Links</p>
                  {task.deliverableVersion && (
                    <span className="text-[11px] text-gray-400 dark:text-violet-400/60 ml-1">v{task.deliverableVersion}</span>
                  )}
                </div>
                <div className="space-y-1.5 mb-2">
                  {(task.deliverableLinks ?? []).map((link, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs bg-gray-50 dark:bg-surface-dark-3 rounded-md px-2 py-1.5">
                      <span className="font-medium text-gray-700 dark:text-violet-200/70 shrink-0">{link.label}</span>
                      <a href={link.url} target="_blank" rel="noopener noreferrer" className="flex-1 truncate text-brand hover:text-brand-hover underline underline-offset-2">
                        {link.url}
                      </a>
                      <button onClick={() => handleRemoveLink(i)} className="p-0.5 text-gray-400 hover:text-status-absent transition-colors duration-150">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  {(task.deliverableLinks ?? []).length === 0 && (
                    <p className="text-xs text-gray-400 dark:text-violet-300/45 italic">No links added.</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    value={addingLink.label}
                    onChange={(e) => setAddingLink((v) => ({ ...v, label: e.target.value }))}
                    placeholder="Label"
                    className="w-20 text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 placeholder:text-gray-400 focus:ring-2 focus:ring-brand focus:outline-none"
                  />
                  <input
                    value={addingLink.url}
                    onChange={(e) => setAddingLink((v) => ({ ...v, url: e.target.value }))}
                    placeholder="https://…"
                    className="flex-1 text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 placeholder:text-gray-400 focus:ring-2 focus:ring-brand focus:outline-none"
                  />
                  <button
                    onClick={handleAddLink}
                    disabled={!addingLink.label.trim() || !addingLink.url.trim()}
                    className="p-1.5 rounded-md bg-brand text-white hover:bg-brand-hover transition-colors duration-150 disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* ── Client approval link ── */}
              <ClientApprovalLinks taskId={task.id} closed={task.status === 'CLOSED'} />

              {/* ── Effort section ── */}
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-4">

                  {/* Estimated */}
                  <div>
                    <div className="flex items-center gap-1 mb-1">
                      <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider">Estimated</p>
                      {(isAdmin || task.reporterId === user?.id) && !editingEstimated && (
                        <button
                          onClick={() => startEditEffort('estimated')}
                          className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-all duration-150 ml-auto"
                        >
                          <Pencil className="w-3 h-3 text-gray-400" />
                        </button>
                      )}
                    </div>
                    {editingEstimated ? (
                      <div className="space-y-1.5">
                        <EffortInput value={effortDraft} onChange={setEffortDraft} />
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => saveEffort('estimated')}
                            className="flex items-center gap-1 px-2 py-1 text-xs font-medium bg-brand text-white rounded-md hover:bg-brand-hover transition-colors duration-150"
                          >
                            <Check className="w-3 h-3" /> Save
                          </button>
                          <button
                            onClick={cancelEffortEdit}
                            className="px-2 py-1 text-xs text-gray-500 dark:text-violet-300/55 border border-gray-200 dark:border-violet-900/40 rounded-md hover:bg-gray-50 dark:hover:bg-surface-dark-3 transition-colors duration-150"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className={cn(
                        'text-sm font-semibold',
                        task.estimatedMinutes
                          ? 'text-gray-800 dark:text-gray-100/80'
                          : 'text-status-absent italic font-normal',
                      )}>
                        {task.estimatedMinutes ? formatEffort(task.estimatedMinutes) : 'Not set'}
                      </p>
                    )}
                  </div>

                  {/* Actual */}
                  <div>
                    <div className="flex items-center gap-1 mb-1">
                      <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider">Actual</p>
                      {isAdmin && task.status === 'CLOSED' && !editingActual && (
                        <button
                          onClick={() => startEditEffort('actual')}
                          className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-all duration-150 ml-auto"
                        >
                          <Pencil className="w-3 h-3 text-gray-400" />
                        </button>
                      )}
                    </div>
                    {editingActual ? (
                      <div className="space-y-1.5">
                        <EffortInput value={effortDraft} onChange={setEffortDraft} />
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => saveEffort('actual')}
                            className="flex items-center gap-1 px-2 py-1 text-xs font-medium bg-brand text-white rounded-md hover:bg-brand-hover transition-colors duration-150"
                          >
                            <Check className="w-3 h-3" /> Save
                          </button>
                          <button
                            onClick={cancelEffortEdit}
                            className="px-2 py-1 text-xs text-gray-500 dark:text-violet-300/55 border border-gray-200 dark:border-violet-900/40 rounded-md hover:bg-gray-50 dark:hover:bg-surface-dark-3 transition-colors duration-150"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : task.status === 'CLOSED' && task.actualMinutes ? (
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-gray-800 dark:text-gray-100/80">
                          {formatEffort(task.actualMinutes)}
                        </p>
                        {task.estimatedMinutes && (() => {
                          const v = formatVariance(task.estimatedMinutes, task.actualMinutes!);
                          return (
                            <span className={cn(
                              'inline-flex text-xs font-medium px-2 py-0.5 rounded-full',
                              v.type === 'over'
                                ? 'bg-red-50 dark:bg-red-900/20 text-status-absent'
                                : 'bg-green-50 dark:bg-green-900/20 text-status-present',
                            )}>
                              {v.type === 'over' ? '+' : ''}{v.text.replace(' over estimate', ' over').replace(' under estimate', ' under')}
                            </span>
                          );
                        })()}
                      </div>
                    ) : (
                      <div>
                        <p className="text-sm font-semibold text-gray-400 dark:text-violet-300/45">—</p>
                        {task.status !== 'CLOSED' && (
                          <p className="text-xs text-gray-400 dark:text-violet-300/45 italic mt-0.5">Set when task is closed</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Effort progress bar — only for open tasks with an estimate */}
                {task.estimatedMinutes && task.status !== 'CLOSED' && (() => {
                  const pct     = task.actualMinutes ? Math.round((task.actualMinutes / task.estimatedMinutes) * 100) : 0;
                  const barPct  = Math.min(pct, 100);
                  const isOver  = pct > 100;
                  const barColor = pct >= 100 ? 'bg-status-absent' : pct >= 80 ? 'bg-status-wfh' : 'bg-brand';
                  return (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <p className="text-xs text-gray-400 dark:text-violet-300/45">Effort progress</p>
                        <p className="text-xs text-gray-400 dark:text-violet-300/45">
                          {pct > 0 ? `${pct}% of estimate` : '—'}
                        </p>
                      </div>
                      <div className="relative h-1.5 bg-gray-100 dark:bg-surface-dark-3 rounded-full overflow-hidden">
                        <div
                          className={cn('h-full rounded-full transition-all duration-500', barColor)}
                          style={{ width: `${barPct}%` }}
                        />
                        {isOver && (
                          <div className="absolute right-0 top-0 h-full w-1 bg-status-absent rounded-full" />
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Description */}
              <div>
                <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-2">Description</p>
                <DescriptionField
                  taskId={task.id}
                  value={task.description ?? null}
                  disabled={task.status === 'CLOSED'}
                  onSave={(text) => handleUpdate({ description: text } as Partial<Task>)}
                />
              </div>

              {/* ══ BUG DETAILS SECTION ══ */}
              {task.itemType === 'BUG' && <BugDetailsSection task={task} user={user} isAdmin={isAdmin} handleUpdate={handleUpdate} />}


              {/* Sub-tasks */}
              {(task.subTasks?.length ?? 0) > 0 && (
                <div>
                  <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-2">
                    Sub-tasks ({task.subTasks!.filter((s) => s.status === 'CLOSED').length}/{task.subTasks!.length})
                  </p>
                  <div className="w-full h-1.5 bg-gray-100 dark:bg-surface-dark-3 rounded-full overflow-hidden mb-3">
                    <div
                      className="h-full bg-status-present rounded-full transition-all duration-500"
                      style={{ width: `${(task.subTasks!.filter((s) => s.status === 'CLOSED').length / task.subTasks!.length) * 100}%` }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    {task.subTasks!.map((sub) => (
                      <div key={sub.id} className="flex items-center gap-2 text-sm">
                        <div className={cn('w-3.5 h-3.5 rounded border-2 shrink-0', sub.status === 'CLOSED' ? 'bg-status-present border-status-present' : 'border-gray-300 dark:border-white/10')} />
                        <span className={cn('text-gray-700 dark:text-violet-200/70', sub.status === 'CLOSED' && 'line-through text-gray-400 dark:text-violet-300/45')}>
                          {sub.title}
                        </span>
                        <span className="text-[11px] text-gray-400 dark:text-violet-300/45 font-mono ml-auto">{sub.humanId}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="border-t border-gray-100 dark:border-violet-900/30" />

              {/* Activity — unified feed */}
              <div>
                <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5" />
                  Activity
                </p>

                <ActivityFeed
                  history={history}
                  comments={liveComments}
                  currentUserId={user?.id ?? ''}
                  isAdmin={isAdmin}
                  highlightId={highlightId}
                  onDeleteComment={(id) => deleteComment.mutate(id)}
                  isDeletingComment={deleteComment.isPending}
                  TiptapViewer={TiptapViewerDynamic as React.ComponentType<{ content: Record<string, unknown> }>}
                />

                <div ref={commentsEndRef} className="mt-1" />

                {/* Comment editor */}
                <div className="mt-4">
                  <CommentEditor
                    taskId={task.id}
                    onSubmit={handlePostComment}
                    isPending={addComment.isPending}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {pendingDoneStatus && task && (
        <DoneTaskModal
          taskTitle={task.title}
          isBug={task.itemType === 'BUG'}
          estimatedMinutes={task.estimatedMinutes}
          suggestedMinutes={task.focusMinutes}
          isPending={updateTask.isPending}
          onConfirm={handleDoneConfirm}
          onCancel={() => setPendingDoneStatus(null)}
        />
      )}

      {pendingCloseOpen && task && (
        <CloseConfirmDialog
          isBug={task.itemType === 'BUG'}
          isPending={updateTask.isPending}
          estimatedMinutes={task.estimatedMinutes}
          currentActualMinutes={task.actualMinutes}
          onConfirm={(actualMinutes) => {
            handleUpdate({ status: 'CLOSED', actualMinutes } as unknown as Partial<Task>);
            setPendingCloseOpen(false);
          }}
          onCancel={() => setPendingCloseOpen(false)}
        />
      )}

      {confirmReopen && task && (
        <ReopenBugDialog
          task={task}
          onClose={() => setConfirmReopen(false)}
        />
      )}
    </>
  );
}
