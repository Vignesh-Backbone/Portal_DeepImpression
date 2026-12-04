'use client';

import { useState, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Plus, Minus, GripVertical, FolderPlus, UserPlus, Paperclip, FileText, ImageIcon, Trash2, UploadCloud } from 'lucide-react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { cn } from '@/lib/utils';
import { SEVERITY_CONFIG } from '@/lib/bugUtils';
import { createBugSchema } from '@/lib/validations/task';
import { useCreateClient } from '@/hooks/useClients';
import { useCreateProject } from '@/hooks/useProjects';
import type { TaskStatus } from '@prisma/client';
import type { BugSeverity } from '@prisma/client';

export type FormValues = z.output<typeof createBugSchema>;

export interface BugReportFormProps {
  defaultStatus?:    TaskStatus;
  defaultProjectId?: string;
  onClose:           () => void;
  onBack?:           () => void;
}

// ── Attachment item ───────────────────────────────────────────────────────────

export interface AttachmentFile {
  id:   string;
  file: File;
  preview?: string; // object URL for images
}

export const ACCEPTED_TYPES = [
  'image/png', 'image/jpeg', 'image/gif', 'image/webp',
  'application/pdf',
  'video/mp4',
  'text/plain', 'text/x-log',
];
export const MAX_FILES      = 5;
export const MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export function fileIcon(type: string) {
  if (type.startsWith('image/')) return <ImageIcon className="w-4 h-4 text-green-500" />;
  if (type === 'application/pdf') return <FileText className="w-4 h-4 text-red-500" />;
  return <Paperclip className="w-4 h-4 text-gray-400" />;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface BugAttachmentsProps {
  files:    AttachmentFile[];
  onChange: (files: AttachmentFile[]) => void;
}

export function BugAttachments({ files, onChange }: BugAttachmentsProps) {
  const inputRef  = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  function addFiles(incoming: FileList | null) {
    if (!incoming) return;
    const errors: string[] = [];
    const next = [...files];

    Array.from(incoming).forEach((f) => {
      if (next.length >= MAX_FILES) { errors.push(`Max ${MAX_FILES} files allowed.`); return; }
      if (f.size > MAX_SIZE_BYTES)  { errors.push(`"${f.name}" exceeds 10 MB.`); return; }
      if (!ACCEPTED_TYPES.includes(f.type)) { errors.push(`"${f.name}" type not supported.`); return; }
      const preview = f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined;
      next.push({ id: `${f.name}-${Date.now()}`, file: f, preview });
    });

    if (errors.length) import('sonner').then(({ toast }) => toast.error(errors[0]));
    onChange(next);
  }

  function removeFile(id: string) {
    const f = files.find((x) => x.id === id);
    if (f?.preview) URL.revokeObjectURL(f.preview);
    onChange(files.filter((x) => x.id !== id));
  }

  return (
    <div className="space-y-2">
      {/* Drop zone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}
        onClick={() => inputRef.current?.click()}
        className={cn(
          'flex flex-col items-center justify-center gap-2 px-4 py-5 rounded-lg border-2 border-dashed cursor-pointer transition-colors duration-150',
          dragOver
            ? 'border-brand bg-brand/5 dark:bg-brand/10'
            : 'border-gray-200 dark:border-violet-900/40 hover:border-brand/50 hover:bg-gray-50 dark:hover:bg-surface-dark-3/50',
        )}
      >
        <UploadCloud className={cn('w-6 h-6 transition-colors duration-150', dragOver ? 'text-brand' : 'text-gray-300 dark:text-violet-400/35')} />
        <p className="text-xs text-gray-500 dark:text-violet-300/55 text-center">
          Drag & drop or <span className="text-brand font-medium">browse</span>
        </p>
        <p className="text-[10px] text-gray-400 dark:text-violet-300/45">
          Images, PDFs, MP4, TXT/LOG · Max {MAX_FILES} files · 10 MB each
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPTED_TYPES.join(',')}
          className="hidden"
          onChange={(e) => addFiles(e.target.files)}
        />
      </div>

      {/* File list */}
      {files.length > 0 && (
        <div className="space-y-1.5">
          {files.map((f) => (
            <div key={f.id} className="flex items-center gap-2.5 px-3 py-2 bg-gray-50 dark:bg-surface-dark-3 rounded-lg border border-gray-100 dark:border-violet-900/40">
              {f.preview
                ? <img src={f.preview} alt={f.file.name} className="w-8 h-8 rounded object-cover shrink-0 border border-gray-200 dark:border-white/10" />
                : <div className="w-8 h-8 rounded bg-white dark:bg-surface-dark-3 border border-gray-200 dark:border-white/10 flex items-center justify-center shrink-0">{fileIcon(f.file.type)}</div>
              }
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-gray-700 dark:text-violet-200/70 truncate">{f.file.name}</p>
                <p className="text-[10px] text-gray-400 dark:text-violet-300/45">{formatBytes(f.file.size)}</p>
              </div>
              <button type="button" onClick={() => removeFile(f.id)}
                className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-400 hover:text-status-absent transition-colors duration-150 shrink-0">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Shared field class helper ─────────────────────────────────────────────────

export function fieldCls(hasError: boolean) {
  return cn(
    'w-full px-3 py-2.5 text-sm bg-gray-50 dark:bg-surface-dark-2 border rounded-lg',
    'focus:ring-2 focus:ring-brand focus:outline-none transition-colors duration-150',
    'text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-violet-300/45',
    hasError
      ? 'border-status-absent focus:ring-status-absent/30'
      : 'border-gray-200 dark:border-violet-900/40',
  );
}

// ── Section label ─────────────────────────────────────────────────────────────

export function SectionLabel({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label className="block text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1.5">
      {children}
      {required && <span className="text-status-absent ml-0.5">*</span>}
    </label>
  );
}

// ── Inline new-client form ────────────────────────────────────────────────────

export const newClientSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100),
});
export type NewClientValues = z.infer<typeof newClientSchema>;

export interface InlineClientFormProps {
  onCreated: (id: string) => void;
  onCancel:  () => void;
}

export function InlineClientForm({ onCreated, onCancel }: InlineClientFormProps) {
  const createClient = useCreateClient();
  const { register, handleSubmit, formState: { errors } } = useForm<NewClientValues>({
    resolver: zodResolver(newClientSchema),
    defaultValues: { name: '' },
  });

  function onSubmit(data: NewClientValues) {
    createClient.mutate(
      { name: data.name },
      { onSuccess: (c) => onCreated(c.id) },
    );
  }

  return (
    <div className="mt-2 p-3 bg-gray-50 dark:bg-surface-dark-3/60 border border-gray-200 dark:border-violet-900/40 rounded-lg space-y-3">
      <p className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider flex items-center gap-1.5">
        <UserPlus className="w-3.5 h-3.5" /> New Client
      </p>
      <div>
        <input {...register('name')} placeholder="Client name" autoFocus className={fieldCls(!!errors.name)} />
        {errors.name && <p className="text-xs text-status-absent mt-1">{errors.name.message}</p>}
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel}
          className="px-3 py-1.5 text-xs font-medium text-gray-600 dark:text-violet-300/55 border border-gray-200 dark:border-white/10 rounded-lg hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-colors duration-150">
          Cancel
        </button>
        <button type="button" onClick={handleSubmit(onSubmit)} disabled={createClient.isPending}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-60 transition-colors duration-150 active:scale-[0.98]">
          {createClient.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
          Create & Select
        </button>
      </div>
    </div>
  );
}

// ── Inline new-project form (scoped to a client) ──────────────────────────────

export const newProjectSchema = z.object({
  name:   z.string().min(1, 'Name is required').max(100),
  prefix: z.string().min(1, 'Prefix is required').max(10)
            .regex(/^[A-Z0-9]+$/, 'Uppercase letters and numbers only'),
});
export type NewProjectValues = z.infer<typeof newProjectSchema>;

export interface InlineProjectFormProps {
  clientId:  string;
  onCreated: (id: string) => void;
  onCancel:  () => void;
}

export function InlineProjectForm({ clientId, onCreated, onCancel }: InlineProjectFormProps) {
  const createProject = useCreateProject();
  const { register, handleSubmit, formState: { errors } } = useForm<NewProjectValues>({
    resolver: zodResolver(newProjectSchema),
    defaultValues: { name: '', prefix: '' },
  });

  function onSubmit(data: NewProjectValues) {
    createProject.mutate(
      { clientId, name: data.name, prefix: data.prefix.toUpperCase() },
      { onSuccess: (p) => onCreated(p.id) },
    );
  }

  return (
    <div className="mt-2 p-3 bg-gray-50 dark:bg-surface-dark-3/60 border border-gray-200 dark:border-violet-900/40 rounded-lg space-y-3">
      <p className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider flex items-center gap-1.5">
        <FolderPlus className="w-3.5 h-3.5" /> New Project
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <input {...register('name')} placeholder="Project name" autoFocus className={fieldCls(!!errors.name)} />
          {errors.name && <p className="text-xs text-status-absent mt-1">{errors.name.message}</p>}
        </div>
        <div>
          <input
            {...register('prefix')} placeholder="PREFIX" maxLength={10}
            className={cn(fieldCls(!!errors.prefix), 'uppercase font-mono')}
            onInput={(e) => { e.currentTarget.value = e.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); }}
          />
          {errors.prefix
            ? <p className="text-xs text-status-absent mt-1">{errors.prefix.message}</p>
            : <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-1">e.g. TP → TP-001</p>}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel}
          className="px-3 py-1.5 text-xs font-medium text-gray-600 dark:text-violet-300/55 border border-gray-200 dark:border-white/10 rounded-lg hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-colors duration-150">
          Cancel
        </button>
        <button type="button" onClick={handleSubmit(onSubmit)} disabled={createProject.isPending}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-60 transition-colors duration-150 active:scale-[0.98]">
          {createProject.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
          Create & Select
        </button>
      </div>
    </div>
  );
}

// ── Severity card ─────────────────────────────────────────────────────────────

export interface SeverityCardProps {
  value:    BugSeverity;
  selected: boolean;
  onSelect: (v: BugSeverity) => void;
}

export function SeverityCard({ value, selected, onSelect }: SeverityCardProps) {
  const cfg = SEVERITY_CONFIG[value];
  return (
    <button
      type="button"
      onClick={() => onSelect(value)}
      className={cn(
        'flex flex-col items-center text-center p-3 rounded-lg border-2 cursor-pointer transition-all duration-150 active:scale-[0.97]',
        selected
          ? `${cfg.borderColor.replace('border-', 'border-')} ${cfg.bgColor} ${cfg.color}`
          : 'border-gray-200 dark:border-violet-900/40 bg-white dark:bg-surface-dark-3 text-gray-500 dark:text-violet-300/55 hover:border-gray-300 dark:hover:border-violet-800/40',
      )}
    >
      <span className="text-lg mb-1">{cfg.icon}</span>
      <span className="text-xs font-semibold">{cfg.label}</span>
      <span className="text-[10px] mt-0.5 leading-tight opacity-75">{cfg.description.split(',')[0]}</span>
    </button>
  );
}

// ── Sortable step row ─────────────────────────────────────────────────────────

export interface StepRowProps {
  id:       string;
  index:    number;
  value:    string;
  canRemove: boolean;
  onChange: (v: string) => void;
  onRemove: () => void;
}

export function SortableStepRow({ id, index, value, canRemove, onChange, onRemove }: StepRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('flex items-center gap-2', isDragging && 'opacity-50')}
    >
      <button type="button" {...attributes} {...listeners}
        className="cursor-grab active:cursor-grabbing p-1 text-gray-300 dark:text-violet-400/35 hover:text-gray-400 dark:hover:text-violet-300/45 shrink-0">
        <GripVertical className="w-3.5 h-3.5" />
      </button>
      <span className="w-5 h-5 rounded-full bg-gray-100 dark:bg-surface-dark-3 text-gray-500 dark:text-violet-300/55 text-[10px] font-semibold flex items-center justify-center shrink-0">
        {index + 1}
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`e.g. ${index === 0 ? 'Navigate to the login page' : index === 1 ? 'Click the submit button' : 'Observe the error'}`}
        className={cn(fieldCls(false), 'flex-1')}
      />
      {canRemove && (
        <button type="button" onClick={onRemove}
          className="p-1.5 rounded-md text-gray-400 dark:text-violet-300/45 hover:text-status-absent hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors duration-150 shrink-0">
          <Minus className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

// ── Severity → default priority map ──────────────────────────────────────────

export const SEVERITY_TO_PRIORITY: Record<BugSeverity, FormValues['priority']> = {
  CRITICAL: 'P0',
  HIGH:     'P1',
  MEDIUM:   'P2',
  LOW:      'P3',
};
