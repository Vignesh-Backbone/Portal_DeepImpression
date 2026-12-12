import { create } from 'zustand';

/** Which of my-tasks lists the side sheet shows. */
export type MyTasksDue = 'overdue' | 'this_week' | undefined;

interface TaskPanelState {
  /** Task open in the side panel on whatever page the person is on. */
  taskId: string | null;
  /** "My open tasks" sheet, opened from the header button or dashboard tiles. */
  list: { due?: MyTasksDue } | null;
  openTask: (id: string) => void;
  closeTask: () => void;
  openList: (due?: MyTasksDue) => void;
  closeList: () => void;
}

export const useTaskPanelStore = create<TaskPanelState>((set) => ({
  taskId: null,
  list: null,
  openTask: (id) => set({ taskId: id }),
  closeTask: () => set({ taskId: null }),
  openList: (due) => set({ list: { due } }),
  closeList: () => set({ list: null }),
}));
