import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CHAT_POLL_BADGE, CHAT_POLL_OPEN } from '@/lib/chat';

export interface ChatMember { id: string; name: string; avatarUrl: string | null }
export interface ChatRoomItem {
  id: string; kind: 'DIRECT' | 'GROUP'; name: string | null; title: string; avatarUrl: string | null; members: ChatMember[];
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

export function useChatUnread() {
  return useQuery({
    queryKey: ['chat', 'unread'],
    queryFn: async () => (await json<{ data: { total: number; chats: number } }>(await fetch('/api/chat/unread'))).data,
    refetchInterval: CHAT_POLL_BADGE, refetchIntervalInBackground: false,
  });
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
    queryFn: async () => json<{ data: ChatMessageItem[]; room: { id: string; kind: string; name: string | null; members: ChatMember[] } }>(await fetch(`/api/chat/rooms/${roomId}`)),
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
    mutationFn: async (input: { userIds: string[]; name?: string }) =>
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
    mutationFn: async (input: { name?: string; addIds?: string[]; leave?: boolean }) =>
      json(await fetch(`/api/chat/rooms/${roomId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['chat'] }); },
  });
}
