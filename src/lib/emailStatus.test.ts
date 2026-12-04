import { describe, expect, it } from 'vitest';
import { emailSetup, explainEmailError } from './emailStatus';

describe('emailSetup', () => {
  it('never exposes the password, only whether there is one', () => {
    const s = emailSetup({ SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'a@b.in', SMTP_PASS: 'secret', SMTP_PORT: '465', SMTP_SECURE: 'true' });
    expect(s).toMatchObject({ configured: true, host: 'smtp.gmail.com', port: 465, secure: true, hasPassword: true });
    expect(JSON.stringify(s)).not.toContain('secret');
  });
  it('is not configured without a password', () => {
    expect(emailSetup({ SMTP_HOST: 'h', SMTP_USER: 'u' }).configured).toBe(false);
  });
});

describe('explainEmailError', () => {
  it('explains a rejected login', () => {
    expect(explainEmailError({ code: 'EAUTH', message: '535-5.7.8 Username and Password not accepted' })).toMatch(/App Password/);
  });
  it('explains an unreachable server', () => {
    expect(explainEmailError({ code: 'ETIMEDOUT', message: 'timeout' })).toMatch(/SMTP_HOST/);
  });
});
