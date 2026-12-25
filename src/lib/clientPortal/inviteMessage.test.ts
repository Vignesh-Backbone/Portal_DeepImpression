import { describe, expect, it } from 'vitest';
import { clientInviteMessage } from './inviteMessage';

const o = { name: 'Asha Menon', clientName: 'Double Horse', email: 'asha@example.com', link: 'https://app.example.com/reset-password?token=abc', loginUrl: 'https://app.example.com/login', hours: 72 };

describe('clientInviteMessage', () => {
  const text = clientInviteMessage(o);
  it('greets by first name and names the client', () => {
    expect(text.startsWith('Hi Asha,')).toBe(true);
    expect(text).toContain('the Double Horse dashboards');
  });
  it('puts the link on its own line, so chat apps make it clickable', () => expect(text.split('\n')).toContain(o.link));
  it('says how long the link lasts, where to sign in and with which email', () => {
    expect(text).toContain('expires in 72 hours');
    expect(text).toContain('https://app.example.com/login');
    expect(text).toContain('(asha@example.com)');
    expect(text).toContain('Forgot password');
  });
  it('still reads well with no name or client name', () => {
    const bare = clientInviteMessage({ ...o, name: ' ', clientName: '' });
    expect(bare.startsWith('Hi there,')).toBe(true);
    expect(bare).toContain('to see your dashboards');
  });
});
