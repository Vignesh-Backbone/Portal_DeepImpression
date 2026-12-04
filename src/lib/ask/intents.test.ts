import { describe, expect, it } from 'vitest';
import { detectIntent, prettyType } from './intents';

describe('detectIntent', () => {
  it.each([
    ['How many leaves do I have left?', 'leave'],
    ['leave balance', 'leave'],
    ["What's due this week?", 'due'],
    ['show my overdue tasks', 'overdue'],
    ['Who is on leave today?', 'away'],
    ["who's off", 'away'],
    ['hours worked today', 'hours'],
    ['next holiday', 'holiday'],
    ['my streak', 'streak'],
    ['upcoming birthdays', 'birthday'],
  ])('%s -> %s', (q, intent) => {
    expect(detectIntent(q)).toBe(intent);
  });
  it('treats plain words as a search', () => {
    expect(detectIntent('nisha')).toBeNull();
    expect(detectIntent('landing page')).toBeNull();
    expect(detectIntent('ab')).toBeNull();
  });
  it('prettifies leave types', () => {
    expect(prettyType('COMP_OFF')).toBe('Comp off');
  });
});
