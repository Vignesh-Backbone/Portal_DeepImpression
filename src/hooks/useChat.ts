import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChatKind } from '@/lib/notifyPrefs';
import { CHAT_POLL_OPEN, chatBadgePoll, type ChatAlert } from '@/lib/chat';

export interface ChatMember { id: string; name: string; avatarUrl: string | null }
export interface ChatRoomItem {
  id: string; kind: 'DIRECT' | 'GROUP'; name: string | null; title: string; avatarUrl: string | null; members: ChatMember[]; clientId: string | null; muted: boolean;
  lastMessageAt: string | null; lastMessageText: string | null; lastAuthorName: string | null; unread: number;
}
export interface ChatMessageItem {
  id: string; authorId: string; authorName: string; authorAvatar: string | null; text: string; deleted: boolean;
  taskRefs: { id: string; humanId: string }[]; taskId: string | null; createdAt: string; editedAt: string | null;
}

async function json<T>(res: Response): Promise<T> {
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j as { error?: string }).error ?? 'Something went wrong');
  return j as T;
}

/** This browser gets chat alerts pushed by the server (even with Desk closed). */
export async function hasChatPush(): Promise<boolean> {
  try { return !!(await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription()); } catch { return false; }
}

export function useChatUnread() {
  const pushed = useRef(false);
  const query = useQuery({
    queryKey: ['chat', 'unread'],
    queryFn: async () => {
      pushed.current = await hasChatPush();
      return (await json<{ data: { total: number; chats: number; latest: ChatAlert[]; prefs: Record<ChatKind, boolean> } }>(await fetch('/api/chat/unread'))).data;
    },
    // A background tab still checks (slowly) so a new message can pop up as a desktop alert, unless the server pushes those.
    refetchInterval: () => chatBadgePoll(typeof document === 'undefined' || document.visibilityState === 'visible', pushed.current),
    refetchIntervalInBackground: true,
  });
  // Back on the tab: check at once, which also starts the regular checks again.
  const { refetch } = query;
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') void refetch(); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [refetch]);
  return query;
}

export function useChatRooms() {
  return useQuery({
    queryKey: ['chat', 'rooms'],
    queryFn: async () => (await json<{ data: ChatRoomItem[] }>(await fetch('/api/chat/rooms'))).data,
    refetchInterval: CHAT_POLL_OPEN * 2,
  });
}

/** The open chat's messages: everything once, then only what is new, every few seconds. */
export function useChatMessages(roomId: string | null) {
  return useQuery({
    queryKey: ['chat', 'room', roomId],
    enabled: !!roomId,
    queryFn: async () => json<{ data: ChatMessageItem[]; room: { id: string; kind: string; name: string | null; clientId: string | null; photoUrl: string | null; hasOwnPhoto: boolean; muted: boolean; members: ChatMember[] } }>(await fetch(`/api/chat/rooms/${roomId}`)),
    refetchInterval: CHAT_POLL_OPEN,
  });
}

export function useSendChat(roomId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (text: string) => json(await fetch(`/api/chat/rooms/${roomId}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['chat'] }); },
  });
}

export function useStartChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { userIds: string[]; name?: string; clientId?: string }) =>
      (await json<{ data: { id: string } }>(await fetch('/api/chat/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }))).data,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['chat', 'rooms'] }); },
  });
}

export function useChatMessageAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { id: string; taskId?: string; remove?: boolean }) =>
      json(await fetch(`/api/chat/messages/${a.id}`, a.remove
        ? { method: 'DELETE' }
        : { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ taskId: a.taskId }) })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['chat'] }); },
  });
}

export function useEditGroup(roomId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { name?: string; addIds?: string[]; leave?: boolean; mute?: boolean }) =>
      json(await fetch(`/api/chat/rooms/${roomId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['chat'] }); },
  });
}

export interface BrandTeam { clientId: string; name: string; memberIds: string[]; existing: { id: string; name: string | null; memberIds: string[] } | null }

/** The people who work on a brand, to fill in its group. */
export function useBrandTeam(clientId: string | null) {
  return useQuery({
    queryKey: ['chat', 'brand-team', clientId],
    enabled: !!clientId,
    queryFn: async () => (await json<{ data: BrandTeam }>(await fetch(`/api/chat/brand-team?clientId=${encodeURIComponent(clientId!)}`))).data,
  });
}

/** Shrinks a picture to a 320 px square (centre crop) JPEG in the browser, so uploads stay small. */
async function squareJpeg(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height), out = 320;
  const c = document.createElement('canvas'); c.width = out; c.height = out;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out, out);
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not read that picture'))), 'image/jpeg', 0.88));
}

/** Set (a file) or remove (null) a group's photo. */
export function useGroupPhoto(roomId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File | null) => {
      if (!file) return json(await fetch(`/api/chat/rooms/${roomId}/photo`, { method: 'DELETE' }));
      const fd = new FormData();
      fd.append('file', new File([await squareJpeg(file)], 'photo.jpg', { type: 'image/jpeg' }));
      return json(await fetch(`/api/chat/rooms/${roomId}/photo`, { method: 'POST', body: fd }));
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['chat'] }); },
  });
}
