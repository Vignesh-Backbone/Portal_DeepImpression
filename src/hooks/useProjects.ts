import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Project } from '@/types';
import { errBody } from '@/lib/errBody';

export function useProjects(clientId?: string) {
  const params = new URLSearchParams();
  if (clientId) params.set('clientId', clientId);

  return useQuery({
    queryKey: ['projects', clientId ?? 'all'],
    queryFn: async (): Promise<Project[]> => {
      const res = await fetch(`/api/projects?${params.toString()}`);
      if (!res.ok) throw new Error('Failed to fetch projects');
      const json = await res.json() as { data: Project[] };
      return json.data;
    },
    staleTime: 1000 * 60 * 2,
  });
}

export function useProject(id: string | null) {
  return useQuery({
    queryKey: ['projects', 'detail', id],
    queryFn: async (): Promise<Project> => {
      const res = await fetch(`/api/projects/${id}`);
      if (!res.ok) throw new Error('Failed to fetch project');
      const json = await res.json() as { data: Project };
      return json.data;
    },
    enabled: !!id,
  });
}

export interface CreateProjectInput {
  clientId:    string;
  name:        string;
  prefix:      string;
  description?: string;
  type?:       'FULL_REVAMP' | 'LP_BUILD' | 'RETAINER' | 'CUSTOM';
  startDate?:  string;
  targetDate?: string;
}

export function useCreateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateProjectInput): Promise<Project> => {
      const res = await fetch('/api/projects', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(input),
      });
      if (!res.ok) {
        const err = await errBody(res);
        throw new Error(typeof err.error === 'string' ? err.error : 'Failed to create project');
      }
      const json = await res.json() as { data: Project };
      return json.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      toast.success('Project created');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

export function useDeleteProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/projects/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = await errBody(res);
        throw new Error(err.error ?? 'Failed to delete project');
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      toast.success('Project deleted');
    },
    onError: (err: Error) => toast.error(err.message),
  });
}
