import { describe, expect, it } from 'vitest';
import { chatMembers, chatParts, directKey, roomTitle, taskIdsIn, taskTitleFrom } from './chat';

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
