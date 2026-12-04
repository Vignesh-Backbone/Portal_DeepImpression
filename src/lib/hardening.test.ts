import { generateKeyPairSync } from 'crypto';
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { sanitizeRichJson } from './richText';
import { contentMatchesType, safeFileName, sniffFile } from './fileSafety';
import { allowedHosts, isAllowedRedirect } from './oauthRedirects';
import { afterFailure, isLocked, LOCK_MS, MAX_FAILS_PER_EMAIL, WINDOW_MS } from './loginThrottle';
import { cronUnauthorized } from './cronAuth';
import { generateStrongPassword } from './passwordUtils';
import { parseServiceAccount, accessToken, resetDriveTokenForTests, uploadFile, shareWithEmail } from './google/drive';
import { docPath, privateRef } from './employeeDocs';

describe('rich text cleaning', () => {
  it('drops keys that can rewrite objects, handlers, styles and unsafe links', () => {
    const dirty = JSON.parse('{"type":"doc","content":[{"type":"text","text":"hi","marks":[{"type":"link","attrs":{"href":"javascript:alert(1)","onclick":"x()","style":"a:b","__proto__":{"polluted":1},"class":"ok"}}]}]}');
    const clean = sanitizeRichJson(dirty) as { content: { marks: { attrs: Record<string, unknown> }[] }[] };
    const attrs = clean.content[0].marks[0].attrs;
    expect(attrs).toEqual({ class: 'ok' });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it('keeps normal links and text untouched', () => {
    const ok = { type: 'doc', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'https://example.com/a?b=1' } }] }] };
    expect(sanitizeRichJson(ok)).toEqual(ok);
  });
  it('cuts off absurdly deep documents', () => {
    let deep: unknown = 'leaf';
    for (let i = 0; i < 100; i++) deep = { a: deep };
    expect(JSON.stringify(sanitizeRichJson(deep))).toContain('null');
  });
});

describe('file safety', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const html = new TextEncoder().encode('<html><script>alert(1)</script>');
  it('recognises real files by their first bytes', () => {
    expect(sniffFile(png)).toBe('png');
    expect(sniffFile(new TextEncoder().encode('%PDF-1.7'))).toBe('pdf');
    expect(sniffFile(html)).toBeNull();
  });
  it('refuses a file whose content does not match what the browser claimed', () => {
    expect(contentMatchesType(png, 'image/png')).toBe(true);
    expect(contentMatchesType(html, 'image/png')).toBe(false);
    expect(contentMatchesType(png, 'application/pdf')).toBe(false);
    expect(contentMatchesType(png, 'text/html')).toBe(false);
  });
  it('cleans filenames before they go into a storage path', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('My résumé (final).pdf')).toBe('My_resume_final_.pdf');
    expect(safeFileName('...')).toBe('file');
    expect(safeFileName('a'.repeat(300)).length).toBeLessThanOrEqual(80);
  });
});

describe('OAuth redirect allow-list', () => {
  it('allows Claude and its subdomains over https only', () => {
    expect(isAllowedRedirect('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(isAllowedRedirect('https://app.claude.ai/cb')).toBe(true);
    expect(isAllowedRedirect('http://claude.ai/cb')).toBe(false);
  });
  it('rejects look-alikes, credentials in the address, and other hosts', () => {
    expect(isAllowedRedirect('https://evilclaude.ai/cb')).toBe(false);
    expect(isAllowedRedirect('https://claude.ai.evil.com/cb')).toBe(false);
    expect(isAllowedRedirect('https://user:pw@claude.ai/cb')).toBe(false);
    expect(isAllowedRedirect('https://attacker.example/cb')).toBe(false);
    expect(isAllowedRedirect('not a url')).toBe(false);
  });
  it('allows local addresses only when switched on, and extra hosts only when listed', () => {
    expect(isAllowedRedirect('http://localhost:3000/cb', allowedHosts(), false)).toBe(false);
    expect(isAllowedRedirect('http://localhost:3000/cb', allowedHosts(), true)).toBe(true);
    expect(isAllowedRedirect('https://chatgpt.com/cb', allowedHosts('chatgpt.com'))).toBe(true);
  });
});

describe('login lockout', () => {
  const t0 = new Date('2026-10-19T10:00:00Z');
  it('locks after the fifth wrong try inside the window', () => {
    let a = afterFailure(null, t0, MAX_FAILS_PER_EMAIL);
    for (let i = 1; i < MAX_FAILS_PER_EMAIL - 1; i++) a = afterFailure(a, new Date(t0.getTime() + i * 1000), MAX_FAILS_PER_EMAIL);
    expect(isLocked(a, new Date(t0.getTime() + 10_000))).toBe(false);
    a = afterFailure(a, new Date(t0.getTime() + 20_000), MAX_FAILS_PER_EMAIL);
    expect(a.failures).toBe(MAX_FAILS_PER_EMAIL);
    expect(isLocked(a, new Date(t0.getTime() + 30_000))).toBe(true);
  });
  it('unlocks after the lock time and forgets old failures', () => {
    const locked = { failures: 5, windowStart: t0, lockedUntil: new Date(t0.getTime() + LOCK_MS) };
    expect(isLocked(locked, new Date(t0.getTime() + LOCK_MS + 1))).toBe(false);
    const later = afterFailure(locked, new Date(t0.getTime() + WINDOW_MS + 1000), MAX_FAILS_PER_EMAIL);
    expect(later.failures).toBe(1);
    expect(later.lockedUntil).toBeNull();
  });
});

describe('scheduled-job secret', () => {
  const req = (h: Record<string, string> = {}) => new NextRequest('https://x.test/api/cron/a', { headers: h });
  it('refuses everything when no secret is configured (fails closed)', () => {
    const saved = process.env.CRON_SECRET; delete process.env.CRON_SECRET;
    expect(cronUnauthorized(req())?.status).toBe(503);
    expect(cronUnauthorized(req({ authorization: 'Bearer anything' }))?.status).toBe(503);
    if (saved) process.env.CRON_SECRET = saved;
  });
  it('accepts the right secret in either header, rejects wrong or missing, and ignores the URL', () => {
    process.env.CRON_SECRET = 's3cret-value';
    expect(cronUnauthorized(req({ authorization: 'Bearer s3cret-value' }))).toBeNull();
    expect(cronUnauthorized(req({ 'x-cron-secret': 's3cret-value' }))).toBeNull();
    expect(cronUnauthorized(req({ authorization: 'Bearer wrong-value!' }))?.status).toBe(401);
    expect(cronUnauthorized(req())?.status).toBe(401);
    expect(cronUnauthorized(new NextRequest('https://x.test/api/cron/a?secret=s3cret-value'))?.status).toBe(401);
    delete process.env.CRON_SECRET;
  });
  it('also accepts the separate scheduler key, but only a long one', () => {
    process.env.CRON_SECRET = 's3cret-value';
    process.env.SCHEDULER_SECRET = 'scheduler-key-0123456789';
    expect(cronUnauthorized(req({ 'x-cron-secret': 'scheduler-key-0123456789' }))).toBeNull();
    expect(cronUnauthorized(req({ 'x-cron-secret': 's3cret-value' }))).toBeNull();
    process.env.SCHEDULER_SECRET = 'short';
    expect(cronUnauthorized(req({ 'x-cron-secret': 'short' }))?.status).toBe(401);
    delete process.env.SCHEDULER_SECRET; delete process.env.CRON_SECRET;
  });
});

describe('generated passwords', () => {
  it('are long, mixed and different every time', () => {
    const set = new Set(Array.from({ length: 50 }, () => generateStrongPassword()));
    expect(set.size).toBe(50);
    for (const p of set) {
      expect(p.length).toBeGreaterThanOrEqual(12);
      expect(/[A-Z]/.test(p) && /[a-z]/.test(p) && /[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p)).toBe(true);
    }
  });
});

describe('HR document references', () => {
  it('stores a private reference and reads the path back, including old public links', () => {
    expect(docPath(privateRef('documents/u1/1-a.pdf'))).toBe('documents/u1/1-a.pdf');
    expect(docPath('https://x.supabase.co/storage/v1/object/public/employee-docs/documents/u1/1-a.pdf')).toBe('documents/u1/1-a.pdf');
    expect(docPath('https://elsewhere.test/file.pdf')).toBeNull();
  });
});

describe('Google Drive client', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const key = { client_email: 'portal@proj.iam.gserviceaccount.com', private_key: privateKey };

  it('reads the key as JSON or base64, and rejects junk', () => {
    expect(parseServiceAccount(JSON.stringify(key))?.client_email).toBe(key.client_email);
    expect(parseServiceAccount(Buffer.from(JSON.stringify(key)).toString('base64'))?.client_email).toBe(key.client_email);
    expect(parseServiceAccount('nonsense')).toBeNull();
    expect(parseServiceAccount(undefined)).toBeNull();
  });

  it('signs in, uploads a file into the folder, and shares it with exactly one email', async () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify(key);
    resetDriveTokenForTests();
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('oauth2')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }));
      if (url.includes('/upload/')) return new Response(JSON.stringify({ id: 'F1', name: 'x.pdf', webViewLink: 'https://drive.google.com/file/d/F1/view' }));
      return new Response(JSON.stringify({}));
    }) as unknown as typeof fetch;

    expect((await accessToken(f))).toBe('tok');
    const file = await uploadFile({ name: 'Payslip.pdf', mimeType: 'application/pdf', body: Buffer.from('%PDF-1.7'), folderId: 'FOLDER' }, f);
    await shareWithEmail(file.id, 'asha@deepimpression.in', f);

    const assertion = new URLSearchParams(String(calls[0].init?.body)).get('assertion')!;
    expect(assertion.split('.')).toHaveLength(3);
    const upload = calls.find((c) => c.url.includes('/upload/'))!;
    expect(String(upload.init?.body)).toContain('"parents":["FOLDER"]');
    expect(String(upload.init?.body)).toContain('copyRequiresWriterPermission');
    expect((upload.init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    const share = calls.find((c) => c.url.includes('/permissions'))!;
    expect(JSON.parse(String(share.init?.body))).toEqual({ type: 'user', role: 'reader', emailAddress: 'asha@deepimpression.in' });
    expect(calls.filter((c) => c.url.includes('/permissions'))).toHaveLength(1);
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    resetDriveTokenForTests();
  });
});

describe('dedicated encryption keys (v2) alongside the older ones (v1)', () => {
  it('vault: new values use VAULT_KEY, old values stay readable, and v2 needs its key', async () => {
    const { encryptSecret, decryptSecret, storedVersion } = await import('./vault/crypto');
    process.env.AUTH_SECRET = 'legacy-auth-secret';
    delete process.env.VAULT_KEY;
    const old = encryptSecret('old-password');
    expect(storedVersion(old)).toBe('v1');

    process.env.VAULT_KEY = 'a-long-random-vault-key-for-tests';
    const fresh = encryptSecret('new-password');
    expect(storedVersion(fresh)).toBe('v2');
    expect(decryptSecret(fresh)).toBe('new-password');
    expect(decryptSecret(old)).toBe('old-password'); // the old format still opens

    delete process.env.VAULT_KEY;
    expect(() => decryptSecret(fresh)).toThrow(); // without its key a v2 value is unreadable
    process.env.VAULT_KEY = 'a-different-key-entirely-for-tests!';
    expect(() => decryptSecret(fresh)).toThrow(); // and the wrong key does not work either
    delete process.env.VAULT_KEY;
  });

  it('HR details: the same, with DETAILS_KEY', async () => {
    const { encryptField, decryptField } = await import('./details/secure');
    process.env.AUTH_SECRET = 'legacy-auth-secret';
    delete process.env.DETAILS_KEY;
    const old = encryptField('ABCDE1234F');
    expect(old.startsWith('v1.')).toBe(true);
    process.env.DETAILS_KEY = 'a-long-random-details-key-for-tests';
    const fresh = encryptField('ABCDE1234F');
    expect(fresh.startsWith('v2.')).toBe(true);
    expect(decryptField(fresh)).toBe('ABCDE1234F');
    expect(decryptField(old)).toBe('ABCDE1234F');
    delete process.env.DETAILS_KEY;
    expect(() => decryptField(fresh)).toThrow();
  });
});
