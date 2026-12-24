import { describe, expect, it } from 'vitest';
import { emailChoices, kindOf, notificationEmailHtml, wantsEmail } from './notifyPrefs';

describe('notification email choices', () => {
  it('sorts notifications into kinds', () => {
    expect(kindOf('TASK_ASSIGNED')).toBe('task_assigned');
    expect(kindOf('TASK_MENTIONED')).toBe('task_mentioned');
    expect(kindOf('TASK_DUE_REMINDER')).toBe('task_due_reminder');
    expect(kindOf('LEAVE_APPLIED')).toBe('leave');
    expect(kindOf('ANNOUNCEMENT')).toBe('new_announcement');
    expect(kindOf('SYSTEM')).toBe('system_alerts');
  });
  it('emails everything by default, except what the person turned off', () => {
    expect(wantsEmail(null, 'TASK_ASSIGNED')).toBe(true);
    expect(wantsEmail({ email: { task_assigned: false } }, 'TASK_ASSIGNED')).toBe(false);
    expect(wantsEmail({ email: { task_assigned: false } }, 'TASK_MENTIONED')).toBe(true);
  });
  it('never doubles up on the ones that already send their own email', () => {
    expect(wantsEmail(null, 'LEAVE_APPROVED')).toBe(false);
    expect(wantsEmail(null, 'REGULARIZATION_REQUEST')).toBe(false);
  });
  it('fills in defaults for the settings page', () => {
    expect(emailChoices({ email: { leave: false } })).toMatchObject({ leave: false, task_assigned: true });
  });
  it('escapes text in the email', () => {
    expect(notificationEmailHtml('<b>Hi</b>', 'a & b', null)).toContain('&lt;b&gt;Hi&lt;/b&gt;');
  });
});

describe('renewal and follow-up emails', () => {
  it('are on until turned off, and off when turned off', async () => {
    const { wantsEmailKind, emailChoices } = await import('./notifyPrefs');
    expect(wantsEmailKind(null, 'reminders')).toBe(true);
    expect(wantsEmailKind({ email: { reminders: false } }, 'reminders')).toBe(false);
    expect(wantsEmailKind({ email: { task_assigned: false } }, 'reminders')).toBe(true);
    expect(emailChoices({ email: { reminders: false } }).reminders).toBe(false);
  });
});
