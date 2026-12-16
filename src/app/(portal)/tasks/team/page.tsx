'use client';

import { useAuth } from '@/hooks/useAuth';
import { seesTeamTasks } from '@/lib/seesAll';
import { TaskBoardPage } from '@/components/tasks/TaskBoardPage';
import { PageLoader } from '@/components/shared/PageLoader';

/** Everyone else's tasks, apart from the person's own board. The list itself is checked in /api/tasks. */
export default function Page() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <PageLoader />;
  if (!seesTeamTasks(user)) return <p className="text-sm text-gray-600 dark:text-gray-300">Team Tasks is not open to you. Your tasks are on the Task Board.</p>;
  return <TaskBoardPage team />;
}
