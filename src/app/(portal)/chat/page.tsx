'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { format, isToday, isYesterday } from 'date-fns';
import { ArrowLeft, Bell, BellOff, Building2, Camera, CheckSquare, MessageCircle, Plus, Search, Send, Trash2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { useEmployeeList } from '@/hooks/useTasks';
import { useBrandTeam, useGroupPhoto, useChatMessageAction, useChatMessages, useChatRooms, useEditGroup, useSendChat, useStartChat, type ChatMessageItem } from '@/hooks/useChat';
import { useClients } from '@/hooks/useClients';
import { UserAvatar } from '@/components/shared/UserAvatar';
import { TaskLink } from '@/components/tasks/TaskLink';
import { TaskForm } from '@/components/tasks/TaskForm';
import { chatParts, CHAT_MAX_TEXT, taskTitleFrom } from '@/lib/chat';

const when = (iso: string) => {
  const d = new Date(iso);
  return isToday(d) ? format(d, 'h:mm a') : isYesterday(d) ? 'Yesterday' : format(d, 'd MMM');
};
const dayLabel = (d: Date) => (isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : format(d, 'EEEE, d MMM'));

export default function ChatPageWrap() {
  return <Suspense fallback={null}><ChatPage /></Suspense>;
}

function ChatPage() {
  const router = useRouter();
  const sp = useSearchParams();
  const roomId = sp.get('room');
  const { user } = useAuth();
  const me = (user?.id as string | undefined) ?? '';
  const { data: rooms = [], isLoading } = useChatRooms();
  const [q, setQ] = useState('');
  const [starting, setStarting] = useState(false);
  const open = (id: string | null) => router.replace(id ? `/chat?room=${id}` : '/chat');

  const shown = rooms.filter((r) => !q || r.title.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="-mx-4 -mt-5 sm:-mx-6 lg:-mx-8 lg:-mt-7 lg:-mb-8 flex h-[calc(100dvh-8.5rem)] lg:h-[calc(100dvh-3.5rem)] min-h-0 overflow-hidden bg-white dark:bg-surface-dark">
      {/* Chat list */}
      <aside className={cn('w-full sm:w-80 shrink-0 border-r border-gray-100 dark:border-violet-900/30 flex flex-col', roomId && 'hidden sm:flex')}>
        <div className="px-4 pt-4 pb-3 space-y-3 border-b border-gray-100 dark:border-violet-900/30">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-semibold text-gray-900 dark:text-white">Chat</h1>
            <span className="flex items-center gap-1.5">
            <DesktopAlerts />
            <button onClick={() => setStarting(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-2.5 py-1.5 text-xs font-medium text-white hover:bg-brand/90">
              <Plus className="size-3.5" /> New chat
            </button>
            </span>
          </div>
          <label className="flex items-center gap-2 rounded-lg bg-gray-50 dark:bg-surface-dark-2 px-2.5 py-1.5 text-sm">
            <Search className="size-4 text-gray-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" className="w-full bg-transparent outline-none text-gray-900 dark:text-white" />
          </label>
        </div>
        <div className="flex-1 overflow-y-auto">
          {isLoading && <p className="p-4 text-sm text-gray-400">Loading…</p>}
          {!isLoading && !shown.length && (
            <div className="p-6 text-center text-sm text-gray-500 dark:text-violet-300/55">
              <MessageCircle className="mx-auto mb-2 size-8 text-gray-300" />
              {rooms.length ? 'No chat matches that.' : 'No chats yet. Start one with a teammate.'}
            </div>
          )}
          {shown.map((r) => (
            <button key={r.id} onClick={() => open(r.id)}
              className={cn('flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-surface-dark-2', r.id === roomId && 'bg-brand/5 dark:bg-brand/10')}>
              {r.kind === 'GROUP'
                ? <GroupAvatar url={r.avatarUrl} brand={!!r.clientId} />
                : <UserAvatar name={r.title} avatarUrl={r.avatarUrl} size="md" />}
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1">
                    <span className={cn('truncate text-sm text-gray-900 dark:text-white', r.unread ? 'font-semibold' : 'font-medium')}>{r.title}</span>
                    {r.muted && <BellOff className="size-3 shrink-0 text-gray-400" aria-label="Alerts off" />}
                  </span>
                  {r.lastMessageAt && <span className="shrink-0 text-[11px] text-gray-400">{when(r.lastMessageAt)}</span>}
                </span>
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-gray-500 dark:text-violet-300/55">
                    {r.lastMessageText ? `${r.kind === 'GROUP' || r.lastAuthorName === 'You' ? `${r.lastAuthorName}: ` : ''}${r.lastMessageText}` : 'No messages yet'}
                  </span>
                  {r.unread > 0 && <span className="shrink-0 rounded-full bg-brand px-1.5 py-px text-[10px] font-semibold text-white">{r.unread > 99 ? '99+' : r.unread}</span>}
                </span>
              </span>
            </button>
          ))}
        </div>
      </aside>

      {/* Open chat */}
      <section className={cn('flex-1 min-w-0 flex-col', roomId ? 'flex' : 'hidden sm:flex')}>
        {roomId ? <Thread key={roomId} roomId={roomId} me={me} onBack={() => open(null)} /> : (
          <div className="m-auto text-center text-sm text-gray-500 dark:text-violet-300/55">
            <MessageCircle className="mx-auto mb-2 size-10 text-gray-300" />
            Pick a chat, or start a new one.
          </div>
        )}
      </section>

      {starting && <NewChat me={me} onClose={() => setStarting(false)} onStarted={(id) => { setStarting(false); open(id); }} />}
    </div>
  );
}

function Thread({ roomId, me, onBack }: { roomId: string; me: string; onBack: () => void }) {
  const { data, isLoading, isError } = useChatMessages(roomId);
  const send = useSendChat(roomId);
  const act = useChatMessageAction();
  const edit = useEditGroup(roomId);
  const [text, setText] = useState('');
  const [taskFrom, setTaskFrom] = useState<ChatMessageItem | null>(null);
  const [adding, setAdding] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const msgs = useMemo(() => data?.data ?? [], [data]);
  const room = data?.room;
  const others = room?.members.filter((m) => m.id !== me) ?? [];
  const title = room?.kind === 'GROUP' ? (room.name || others.map((o) => o.name.split(' ')[0]).join(', ')) : (others[0]?.name ?? 'Chat');
  const lastId = msgs[msgs.length - 1]?.id;

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [lastId]);

  const submit = () => {
    const t = text.trim();
    if (!t || send.isPending) return;
    send.mutate(t, { onSuccess: () => setText('') });
  };

  if (isError) return <div className="m-auto text-sm text-gray-500">This chat could not be opened.</div>;

  let lastDay = '';
  return (
    <>
      <header className="flex items-center gap-3 border-b border-gray-100 dark:border-violet-900/30 px-4 py-3">
        <button onClick={onBack} className="sm:hidden p-1 -ml-1"><ArrowLeft className="size-5" /></button>
        {room?.kind === 'GROUP' && <GroupPhotoButton roomId={roomId} url={room.photoUrl} own={room.hasOwnPhoto} brand={!!room.clientId} />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{title}</p>
          {room?.kind === 'GROUP' && <p className="truncate text-xs text-gray-500 dark:text-violet-300/55">{room.members.map((m) => (m.id === me ? 'You' : m.name.split(' ')[0])).join(', ')}</p>}
        </div>
        {room && (
          <button onClick={() => edit.mutate({ mute: !room.muted })} disabled={edit.isPending}
            title={room.muted ? 'Alerts are off for this chat. Click to turn them on.' : 'Turn off pop-up alerts for this chat'}
            className="rounded-lg border border-gray-200 dark:border-violet-900/40 p-1.5 text-gray-500 hover:border-brand/40 hover:text-brand">
            {room.muted ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />}
          </button>
        )}
        {room?.kind === 'GROUP' && (
          <button onClick={() => setAdding(true)} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-violet-900/40 px-2 py-1 text-xs text-gray-600 dark:text-zinc-300 hover:border-brand/40">
            <Plus className="size-3.5" /> People
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-1">
        {isLoading && <p className="text-sm text-gray-400">Loading…</p>}
        {!isLoading && !msgs.length && <p className="pt-10 text-center text-sm text-gray-500 dark:text-violet-300/55">Say hello. Write a task ID like TASK-095 and it becomes a link.</p>}
        {msgs.map((m, i) => {
          const d = new Date(m.createdAt);
          const label = dayLabel(d);
          const showDay = label !== lastDay; lastDay = label;
          const mine = m.authorId === me;
          const prev = msgs[i - 1];
          const grouped = !showDay && prev && prev.authorId === m.authorId && d.getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000;
          return (
            <div key={m.id}>
              {showDay && <p className="my-3 text-center text-[11px] font-medium uppercase tracking-wider text-gray-400">{label}</p>}
              <div className={cn('group flex items-end gap-2', mine && 'flex-row-reverse', grouped ? 'mt-0.5' : 'mt-3')}>
                <span className="w-7 shrink-0">{!mine && !grouped && <UserAvatar name={m.authorName} avatarUrl={m.authorAvatar} size="sm" />}</span>
                <div className={cn('max-w-[75%] min-w-0', mine && 'text-right')}>
                  {!mine && !grouped && room?.kind === 'GROUP' && <p className="mb-0.5 text-[11px] font-medium text-gray-500">{m.authorName}</p>}
                  <div className={cn('inline-block rounded-2xl px-3 py-2 text-sm text-left whitespace-pre-wrap break-words',
                    m.deleted ? 'italic text-gray-400 bg-gray-50 dark:bg-surface-dark-2'
                      : mine ? 'bg-brand text-white' : 'bg-gray-100 text-gray-900 dark:bg-surface-dark-2 dark:text-white')}>
                    {m.deleted ? 'Message deleted' : chatParts(m.text, m.taskRefs).map((p, k) => p.kind === 'text' ? <span key={k}>{p.text}</span> : (
                      <TaskLink key={k} taskId={p.id} className={cn('rounded px-1 font-medium underline underline-offset-2', mine ? 'bg-white/15' : 'bg-brand/10 text-brand')}>{p.humanId}</TaskLink>
                    ))}
                    <span className={cn('ml-2 align-bottom text-[10px]', mine ? 'text-white/70' : 'text-gray-400')}>{format(d, 'h:mm a')}</span>
                  </div>
                  {m.taskId && !m.deleted && (
                    <p className="mt-0.5 text-[11px]"><TaskLink taskId={m.taskId} className="inline-flex items-center gap-1 text-brand hover:underline"><CheckSquare className="size-3" /> Task made from this</TaskLink></p>
                  )}
                </div>
                {!m.deleted && (
                  <div className="mb-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    {!m.taskId && <button title="Make this a task" onClick={() => setTaskFrom(m)} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-brand dark:hover:bg-surface-dark-2"><CheckSquare className="size-3.5" /></button>}
                    {mine && <button title="Delete message" onClick={() => act.mutate({ id: m.id, remove: true })} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-red-500 dark:hover:bg-surface-dark-2"><Trash2 className="size-3.5" /></button>}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>

      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex items-end gap-2 border-t border-gray-100 dark:border-violet-900/30 p-3">
        <textarea
          value={text} onChange={(e) => setText(e.target.value.slice(0, CHAT_MAX_TEXT))} rows={1} placeholder="Write a message"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
          className="max-h-40 min-h-[40px] flex-1 resize-none rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-white"
        />
        <button type="submit" disabled={!text.trim() || send.isPending} className="grid size-10 place-items-center rounded-xl bg-brand text-white disabled:opacity-40" title="Send (Enter)">
          <Send className="size-4" />
        </button>
      </form>
      {send.isError && <p className="px-4 pb-2 text-xs text-red-500">{(send.error as Error).message}</p>}

      {taskFrom && (
        <TaskForm
          defaultTitle={taskTitleFrom(taskFrom.text)}
          defaultDescription={`From ${taskFrom.authorName} in chat (${format(new Date(taskFrom.createdAt), 'd MMM, h:mm a')}):\n${taskFrom.text}`}
          defaultAssigneeId={room?.kind === 'DIRECT' ? (taskFrom.authorId === me ? others[0]?.id : taskFrom.authorId) : undefined}
          onClose={() => setTaskFrom(null)}
          onCreated={(t) => act.mutate({ id: taskFrom.id, taskId: t.id })}
        />
      )}
      {adding && room && <AddPeople roomId={roomId} have={room.members.map((m) => m.id)} onClose={() => setAdding(false)} />}
    </>
  );
}

function PeoplePicker({ exclude, chosen, setChosen }: { exclude: string[]; chosen: string[]; setChosen: (ids: string[]) => void }) {
  const { data: people = [] } = useEmployeeList();
  const [q, setQ] = useState('');
  const list = people.filter((p) => !exclude.includes(p.id) && (!q || p.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" autoFocus
        className="mb-2 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-white" />
      <div className="max-h-72 overflow-y-auto space-y-0.5">
        {list.map((p) => {
          const on = chosen.includes(p.id);
          return (
            <button key={p.id} type="button" onClick={() => setChosen(on ? chosen.filter((x) => x !== p.id) : [...chosen, p.id])}
              className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm', on ? 'bg-brand/10' : 'hover:bg-gray-50 dark:hover:bg-surface-dark-3')}>
              <UserAvatar name={p.name} avatarUrl={p.avatarUrl} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-gray-900 dark:text-white">{p.name}</span>
                {p.designation && <span className="block truncate text-xs text-gray-500">{p.designation}</span>}
              </span>
              <span className={cn('size-4 rounded border', on ? 'border-brand bg-brand' : 'border-gray-300')} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30 dark:bg-black/50" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
        <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-violet-900/40 dark:bg-surface-dark-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">{title}</h2>
            <button onClick={onClose} className="rounded p-1 hover:bg-gray-100 dark:hover:bg-surface-dark-3"><X className="size-4 text-gray-500" /></button>
          </div>
          {children}
        </div>
      </div>
    </>
  );
}

/** A group's picture: its photo or brand logo (fitted, on white), else a group or brand icon. */
function GroupAvatar({ url, brand, size = 9 }: { url: string | null; brand: boolean; size?: 9 | 10 }) {
  const [broken, setBroken] = useState(false);
  const box = size === 10 ? 'size-10' : 'size-9';
  if (url && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" onError={() => setBroken(true)} className={cn(box, 'shrink-0 rounded-full border border-gray-100 bg-white object-contain dark:border-violet-900/40')} />;
  }
  return <span className={cn(box, 'grid shrink-0 place-items-center rounded-full bg-brand/10 text-brand')}>{brand ? <Building2 className="size-4" /> : <Users className="size-4" />}</span>;
}

/** The group's picture in the chat header: click to set a photo; a small menu to remove it. Any member can change it. */
function GroupPhotoButton({ roomId, url, own, brand }: { roomId: string; url: string | null; own: boolean; brand: boolean }) {
  const photo = useGroupPhoto(roomId);
  const input = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState(false);
  return (
    <div className="relative">
      <button type="button" onClick={() => (own ? setMenu((m) => !m) : input.current?.click())} disabled={photo.isPending}
        title={own ? 'Change or remove the group photo' : 'Add a group photo'} className="group/ph relative block rounded-full">
        <GroupAvatar url={url} brand={brand} size={10} />
        <span className={cn('absolute inset-0 grid place-items-center rounded-full bg-black/40 text-white transition-opacity', photo.isPending ? 'opacity-100' : 'opacity-0 group-hover/ph:opacity-100')}>
          <Camera className="size-4" />
        </span>
      </button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; setMenu(false); if (f) photo.mutate(f, { onError: (err) => toast.error((err as Error).message) }); }} />
      {menu && (
        <div className="absolute left-0 top-11 z-20 w-40 rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg dark:border-violet-900/40 dark:bg-surface-dark-2">
          <button type="button" onClick={() => input.current?.click()} className="block w-full px-3 py-1.5 text-left hover:bg-gray-50 dark:text-white dark:hover:bg-surface-dark-3">Change photo</button>
          <button type="button" onClick={() => { setMenu(false); photo.mutate(null); }} className="block w-full px-3 py-1.5 text-left text-red-600 hover:bg-gray-50 dark:hover:bg-surface-dark-3">
            {brand ? 'Use brand logo' : 'Remove photo'}
          </button>
        </div>
      )}
    </div>
  );
}

type NewMode = 'person' | 'group' | 'brand';

function NewChat({ me, onClose, onStarted }: { me: string; onClose: () => void; onStarted: (id: string) => void }) {
  const start = useStartChat();
  const [mode, setMode] = useState<NewMode>('person');
  const [chosen, setChosen] = useState<string[]>([]);
  const [name, setName] = useState('');
  const pick = (m: NewMode) => { setMode(m); setChosen([]); setName(''); start.reset(); };
  const tabs: [NewMode, string][] = [['person', 'One person'], ['group', 'Group'], ['brand', 'Brand group']];
  return (
    <Modal title="New chat" onClose={onClose}>
      <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg bg-gray-100 p-1 text-xs dark:bg-surface-dark-3">
        {tabs.map(([m, label]) => (
          <button key={m} type="button" onClick={() => pick(m)}
            className={cn('rounded-md py-1.5 font-medium', mode === m ? 'bg-white text-brand shadow-sm dark:bg-surface-dark-2' : 'text-gray-600 dark:text-zinc-300')}>{label}</button>
        ))}
      </div>

      {mode === 'brand' ? <BrandGroup me={me} onStarted={onStarted} /> : (
        <>
          {mode === 'group' && (
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Group name, e.g. Design team" autoFocus
              className="mb-2 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-white" />
          )}
          <PeoplePicker exclude={[me]} chosen={chosen}
            setChosen={(ids) => setChosen(mode === 'person' ? ids.slice(-1) : ids)} />
          {start.isError && <p className="mt-2 text-xs text-red-500">{(start.error as Error).message}</p>}
          <button disabled={!chosen.length || (mode === 'group' && !name.trim()) || start.isPending}
            onClick={() => start.mutate({ userIds: chosen, ...(mode === 'group' ? { name: name.trim() } : {}) }, { onSuccess: (r) => onStarted(r.id) })}
            className="mt-4 w-full rounded-lg bg-brand py-2 text-sm font-medium text-white disabled:opacity-40">
            {mode === 'person' ? (chosen.length ? 'Start chat' : 'Pick a person')
              : !name.trim() ? 'Name the group' : chosen.length ? `Create group (${chosen.length + 1} people)` : 'Pick people'}
          </button>
        </>
      )}
    </Modal>
  );
}

/** A group for one brand: everyone who works on it is ticked to start with; one group per brand. */
function BrandGroup({ me, onStarted }: { me: string; onStarted: (id: string) => void }) {
  const { data: clients = [] } = useClients();
  const start = useStartChat();
  const [clientId, setClientId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const team = useBrandTeam(clientId);
  const [chosen, setChosen] = useState<string[]>([]);
  const [filledFor, setFilledFor] = useState<string | null>(null);
  if (team.data && filledFor !== team.data.clientId) {
    setFilledFor(team.data.clientId);
    setChosen(team.data.memberIds.filter((id) => id !== me && !team.data!.existing?.memberIds.includes(id)));
  }
  const existing = team.data?.existing;
  const client = clients.find((c) => c.id === clientId);

  if (!clientId) {
    const list = clients.filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()));
    return (
      <div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search brands" autoFocus
          className="mb-2 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-white" />
        <div className="max-h-72 overflow-y-auto space-y-0.5">
          {list.map((c) => (
            <button key={c.id} type="button" onClick={() => setClientId(c.id)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-gray-50 dark:hover:bg-surface-dark-3">
              <span className="grid size-7 place-items-center rounded-full bg-brand/10 text-brand"><Building2 className="size-3.5" /></span>
              <span className="truncate text-gray-900 dark:text-white">{c.name}</span>
            </button>
          ))}
          {!list.length && <p className="p-3 text-center text-sm text-gray-500">No brand matches that.</p>}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900 dark:text-white"><Building2 className="size-4 text-brand" /> {client?.name ?? 'Brand'}</p>
        <button type="button" onClick={() => { setClientId(null); setFilledFor(null); setChosen([]); }} className="text-xs text-brand hover:underline">Change brand</button>
      </div>
      <p className="mb-2 text-xs text-gray-500 dark:text-violet-300/55">
        {team.isLoading ? 'Finding the team…'
          : existing ? `This brand already has a group (${existing.memberIds.length} people). Anyone ticked below is added to it.`
          : 'Ticked: the account lead and everyone with a task on this brand in the last 4 months. Change as you like.'}
      </p>
      <PeoplePicker exclude={[me, ...(existing?.memberIds ?? [])]} chosen={chosen} setChosen={setChosen} />
      {start.isError && <p className="mt-2 text-xs text-red-500">{(start.error as Error).message}</p>}
      <button disabled={team.isLoading || start.isPending || (!existing && !chosen.length)}
        onClick={() => start.mutate({ userIds: chosen, clientId }, { onSuccess: (r) => onStarted(r.id) })}
        className="mt-4 w-full rounded-lg bg-brand py-2 text-sm font-medium text-white disabled:opacity-40">
        {existing ? (chosen.length ? `Add ${chosen.length} and open the group` : 'Open the group') : chosen.length ? `Create ${client?.name ?? 'brand'} group (${chosen.length + 1} people)` : 'Pick people'}
      </button>
    </div>
  );
}

/** Desktop alerts: asks the browser once, so chat messages also pop up when Desk is in a background tab. */
function DesktopAlerts() {
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>('default');
  useEffect(() => { setPerm(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission); }, []);
  if (perm === 'unsupported' || perm === 'granted') return null;
  return (
    <button type="button" disabled={perm === 'denied'}
      onClick={() => { void Notification.requestPermission().then(setPerm); }}
      title={perm === 'denied' ? 'Desktop alerts are blocked for Desk in this browser. Allow notifications in the browser’s site settings to turn them on.' : 'Show chat messages as desktop notifications when Desk is in the background'}
      className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-gray-600 hover:border-brand/40 hover:text-brand disabled:opacity-50 dark:border-violet-900/40 dark:text-zinc-300">
      <Bell className="size-3.5" /> {perm === 'denied' ? 'Alerts blocked' : 'Desktop alerts'}
    </button>
  );
}

function AddPeople({ roomId, have, onClose }: { roomId: string; have: string[]; onClose: () => void }) {
  const edit = useEditGroup(roomId);
  const [chosen, setChosen] = useState<string[]>([]);
  return (
    <Modal title="Add people to this group" onClose={onClose}>
      <PeoplePicker exclude={have} chosen={chosen} setChosen={setChosen} />
      <button disabled={!chosen.length || edit.isPending} onClick={() => edit.mutate({ addIds: chosen }, { onSuccess: onClose })}
        className="mt-4 w-full rounded-lg bg-brand py-2 text-sm font-medium text-white disabled:opacity-40">Add</button>
    </Modal>
  );
}
