import { describe, expect, it } from 'vitest';
import { CHAT_POLL_BADGE, CHAT_POLL_HIDDEN, chatAlertsToShow, chatBadgePoll, chatMembers, chatParts, directKey, roomTitle, taskIdsIn, taskTitleFrom } from './chat';

describe('chat helpers', () => {
  it('gives two people one direct room whoever starts it', () => {
    expect(directKey('b', 'a')).toBe(directKey('a', 'b'));
  });
  it('finds task IDs once each', () => {
    expect(taskIdsIn('Done TASK-095 and TASK-095, also GW-001; not task-1 or A-1')).toEqual(['TASK-095', 'GW-001']);
  });
  it('turns known task IDs into links and leaves the rest as text', () => {
    expect(chatParts('See TASK-095 and TASK-999 please', [{ id: 't95', humanId: 'TASK-095' }])).toEqual([
      { kind: 'text', text: 'See ' }, { kind: 'task', humanId: 'TASK-095', id: 't95' }, { kind: 'text', text: ' and TASK-999 please' },
    ]);
    expect(chatParts('hello', null)).toEqual([{ kind: 'text', text: 'hello' }]);
  });
  it('names a room for the person looking at it', () => {
    const names = new Map([['me', 'Vineeth'], ['a', 'Anju'], ['v', 'Vignesh']]);
    expect(roomTitle({ kind: 'DIRECT', memberIds: ['me', 'a'] }, 'me', names)).toBe('Anju');
    expect(roomTitle({ kind: 'GROUP', name: 'Ops', memberIds: ['me', 'a', 'v'] }, 'me', names)).toBe('Ops');
    expect(roomTitle({ kind: 'GROUP', name: '', memberIds: ['me', 'a', 'v'] }, 'me', names)).toBe('Anju, Vignesh');
  });
  it('keeps the creator in a new chat, once', () => {
    expect(chatMembers('me', ['a', 'me', 'a', ''])).toEqual(['me', 'a']);
  });
  it('makes a task title from the first line', () => {
    expect(taskTitleFrom('  Send the Bosch file\nthanks')).toBe('Send the Bosch file');
  });
});

describe('chatAlertsToShow', () => {
  const a = (roomId: string, at: string) => ({ roomId, at, title: roomId, author: 'Anju', text: 'hi', unread: 1, kind: 'DIRECT' as const });
  it('pops chats with a message newer than the last one alerted, newest first, never the open chat', () => {
    const latest = [a('r1', '2026-12-15T10:00:00Z'), a('r2', '2026-12-15T10:05:00Z'), a('r3', '2026-12-15T10:06:00Z')];
    const seen = { r1: '2026-12-15T10:00:00Z', r2: '2026-12-15T10:01:00Z' };
    expect(chatAlertsToShow(latest, seen, 'r3').map((x) => x.roomId)).toEqual(['r2']);
    expect(chatAlertsToShow(latest, seen, null).map((x) => x.roomId)).toEqual(['r3', 'r2']);
  });
});

describe('chatBadgePoll', () => {
  it('checks often on the tab being looked at, slowly in the background, and not at all there when alerts are pushed', () => {
    expect(chatBadgePoll(true, false)).toBe(CHAT_POLL_BADGE);
    expect(chatBadgePoll(true, true)).toBe(CHAT_POLL_BADGE);
    expect(chatBadgePoll(false, false)).toBe(CHAT_POLL_HIDDEN);
    expect(chatBadgePoll(false, true)).toBe(false);
    expect(CHAT_POLL_HIDDEN).toBeGreaterThan(CHAT_POLL_BADGE);
  });
});
