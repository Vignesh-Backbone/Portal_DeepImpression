'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Paperclip } from 'lucide-react';
import { DescriptionDisplay } from '@/components/tasks/detail/PanelParts';
import { uploadTaskMedia } from '@/lib/uploadTaskMedia';
import { ACCEPT_ATTR, hasPending, insertToken, kindOfMime, mediaToken, pendingToken, stripPending, validateStart } from '@/lib/taskMedia';

const isEditable = (el: EventTarget | null) => {
  const n = el as HTMLElement | null;
  return !!n && (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.tagName === 'SELECT' || n.isContentEditable);
};
const mediaFilesOf = (list: FileList | null | undefined) => Array.from(list ?? []).filter((f) => kindOfMime(f.type));

/**
 * The task description. Click to edit like before, and now pictures and videos go straight in: paste a screenshot
 * with Ctrl+V (even before clicking into the box), drag a file in, or use the paperclip. They upload to the company
 * Drive and appear in the text where the cursor was; the description is saved as soon as the upload finishes.
 */
export function DescriptionField({ taskId, value, onSave, disabled }: { taskId: string; value: string | null; onSave: (text: string) => void; disabled?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [uploads, setUploads] = useState<Record<string, { name: string; pct: number }>>({});
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef('');
  const busy = useRef(0);
  const picking = useRef(false);
  const latest = useRef({ value, onSave, taskId, disabled });
  latest.current = { value, onSave, taskId, disabled };

  const setBoth = useCallback((text: string) => { draftRef.current = text; setDraft(text); }, []);

  const startEdit = useCallback(() => { if (latest.current.disabled) return; setBoth(latest.current.value ?? ''); setEditing(true); }, [setBoth]);

  function finish(save: boolean) {
    if (save) {
      const clean = stripPending(draftRef.current);
      if (clean !== (latest.current.value ?? '')) latest.current.onSave(clean);
    }
    setEditing(false);
  }

  const addFiles = useCallback((files: File[], caretAtEnd = false) => {
    const { taskId: tid } = latest.current;
    for (const file of files) {
      const v = validateStart({ name: file.name, mimeType: file.type, size: file.size });
      if (!v.ok) { toast.error(v.error); continue; }
      const key = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const caret = caretAtEnd || !taRef.current ? draftRef.current.length : taRef.current.selectionStart;
      setBoth(insertToken(draftRef.current, caret, pendingToken(key)).text);
      busy.current++;
      setUploads((u) => ({ ...u, [key]: { name: v.name, pct: 0 } }));
      uploadTaskMedia(tid, file, (pct) => setUploads((u) => (u[key] ? { ...u, [key]: { ...u[key], pct } } : u)))
        .then(({ id, kind }) => setBoth(draftRef.current.replace(pendingToken(key), mediaToken(kind, id))))
        .catch((e: Error) => { setBoth(draftRef.current.replace(pendingToken(key), '')); toast.error(e.message); })
        .finally(() => {
          busy.current--;
          setUploads((u) => { const { [key]: _gone, ...rest } = u; return rest; });
          if (busy.current === 0 && !hasPending(draftRef.current)) {
            // the picture is now part of the text: keep it by saving straight away, and stay in the box
            const clean = stripPending(draftRef.current);
            if (clean !== (latest.current.value ?? '')) latest.current.onSave(clean);
            taRef.current?.focus();
          }
        });
    }
  }, [setBoth]);

  // if the file picker is closed without choosing, the box must go back to saving when you click away
  useEffect(() => {
    const onFocus = () => { setTimeout(() => { picking.current = false; }, 400); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  // Ctrl+V of a picture/video while nothing else is being typed in: open the description and add it at the end
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (latest.current.disabled || isEditable(e.target)) return;
      const files = mediaFilesOf(e.clipboardData?.files);
      if (!files.length) return;
      e.preventDefault();
      if (!editing) { setBoth(latest.current.value ?? ''); setEditing(true); }
      addFiles(files, true);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [editing, addFiles, setBoth]);

  const pending = Object.entries(uploads);

  return (
    <div
      onDragOver={(e) => { if (!disabled && e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDrop={(e) => {
        const files = mediaFilesOf(e.dataTransfer.files);
        if (disabled || !files.length) return;
        e.preventDefault();
        if (!editing) { setBoth(value ?? ''); setEditing(true); }
        addFiles(files, !editing);
      }}
    >
      {editing ? (
        <>
          <textarea
            ref={taRef}
            autoFocus
            value={draft}
            onChange={(e) => setBoth(e.target.value)}
            onPaste={(e) => {
              const files = mediaFilesOf(e.clipboardData.files);
              if (!files.length) return; // ordinary text paste
              e.preventDefault();
              addFiles(files);
            }}
            onBlur={() => { if (busy.current > 0 || picking.current) return; finish(true); }}
            onKeyDown={(e) => { if (e.key === 'Escape' && busy.current === 0) finish(false); }}
            rows={4}
            placeholder="Add a description… paste a screenshot with Ctrl+V"
            className="w-full text-sm bg-gray-50 dark:bg-surface-dark-3 border border-brand rounded-lg px-3 py-2.5 text-gray-700 dark:text-violet-200/70 placeholder:text-gray-400 dark:placeholder:text-violet-300/45 focus:ring-2 focus:ring-brand focus:outline-none resize-y transition-colors duration-150"
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-violet-300/60">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()} // keep the cursor in the box
              onClick={() => { picking.current = true; fileRef.current?.click(); }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-gray-700 dark:text-violet-200 hover:bg-gray-100 dark:hover:bg-white/10"
            >
              <Paperclip className="w-3.5 h-3.5" /> Add picture or video
            </button>
            <span>Paste with Ctrl+V, or drag a file in. Click outside to save.</span>
            <input
              ref={fileRef} type="file" accept={ACCEPT_ATTR} multiple hidden
              onChange={(e) => { picking.current = false; const f = mediaFilesOf(e.target.files); e.target.value = ''; if (f.length) addFiles(f); else taRef.current?.focus(); }}
            />
          </div>
          {pending.map(([key, u]) => (
            <p key={key} className="mt-1 flex items-center gap-2 text-xs text-brand"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading {u.name}… {u.pct}%</p>
          ))}
        </>
      ) : value ? (
        <DescriptionDisplay text={value} onEdit={startEdit} />
      ) : (
        <p onClick={startEdit} className={`text-sm text-gray-400 dark:text-violet-300/45 italic rounded px-1 -mx-1 py-0.5 transition-colors duration-150 ${disabled ? '' : 'cursor-text hover:bg-gray-50 dark:hover:bg-surface-dark-3/60'}`}>
          Add a description… or paste a screenshot
        </p>
      )}
    </div>
  );
}
