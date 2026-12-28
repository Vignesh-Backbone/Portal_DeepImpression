/**
 * Read-only Gmail for Cases: the mailbox the Ops team copy (info@backboneindia.com, or any account that receives
 * those mails). One link for the whole company, kept on CompanySettings.caseMail. Uses the same Google OAuth client
 * as Drive and Calendar (GOOGLE_DRIVE_CLIENT_ID/SECRET).
 */
import { prisma } from '@/lib/prisma';
import { decryptToken, encryptToken } from '@/lib/meta/crypto';
import { emailFromIdToken, oauthClient, type OAuthClient } from '@/lib/google/driveOAuth';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
export const GMAIL_SCOPES = 'openid email https://www.googleapis.com/auth/gmail.readonly';

export class GmailError extends Error {
  constructor(message: string, public code: 'not_configured' | 'not_connected' | 'revoked' | 'google') { super(message); }
}

export interface CaseMailState {
  refreshToken?: string; email?: string | null; connectedAt?: string; lastScanAt?: string;
  lastScan?: { scanned: number; created: number; updated: number; days: number };
  unmatched?: { caseId: string; text: string; subject: string; at: string; platform?: string; status?: string }[];
  /** Mails already read for task updates (newest first), so a mail never moves a task twice. */
  taskMailSeen?: string[];
  lastTaskScan?: { at: string; scanned: number; moved: number; created?: number; proposals?: number; replyTasks?: number; replied?: number };
  /** Mails already read for Flipkart POs (newest first), and the last look. */
  poMailSeen?: string[];
  lastPoScan?: { at: string; read: number; added: number; errors: number };
  /** WhatsApp log (Mail Log sheet) read up to this message time (ms), the old Desk chat cursor is no longer used. */
  waLastTs?: number;
  chatLastAt?: string;
  lastTalkScan?: { at: string; whatsapp: number; chat?: number; moved: number; created: number };
}

export const gmailClient = (): OAuthClient | null => oauthClient();

export function gmailAuthUrl(client: OAuthClient, redirectUri: string, state: string): string {
  const q = new URLSearchParams({ client_id: client.id, redirect_uri: redirectUri, response_type: 'code', scope: GMAIL_SCOPES, state, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false' });
  return `${AUTH}?${q.toString()}`;
}

async function postForm(url: string, body: Record<string, string>) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString(), signal: AbortSignal.timeout(10_000) });
  const json = await res.json().catch(() => ({})) as Record<string, string | number | undefined>;
  return { ok: res.ok, json };
}

export async function loadCaseMail(): Promise<CaseMailState> {
  const s = await prisma.companySettings.findUnique({ where: { id: 'singleton' }, select: { caseMail: true } });
  return ((s?.caseMail ?? {}) as CaseMailState);
}
export async function saveCaseMail(patch: Partial<CaseMailState>) {
  const next = { ...(await loadCaseMail()), ...patch };
  await prisma.companySettings.upsert({ where: { id: 'singleton' }, update: { caseMail: next as object }, create: { id: 'singleton', caseMail: next as object } });
}

export async function exchangeGmailCode(client: OAuthClient, code: string, redirectUri: string) {
  const r = await postForm(TOKEN, { code, client_id: client.id, client_secret: client.secret, redirect_uri: redirectUri, grant_type: 'authorization_code' });
  if (!r.ok) throw new GmailError(`Google refused the sign-in: ${r.json.error_description ?? r.json.error}`, 'google');
  const refreshToken = r.json.refresh_token as string | undefined;
  if (!refreshToken) throw new GmailError('Google did not give lasting access. Remove the portal at myaccount.google.com/permissions and connect again.', 'google');
  const email = emailFromIdToken(r.json.id_token as string | undefined);
  await saveCaseMail({ refreshToken: encryptToken(refreshToken), email, connectedAt: new Date().toISOString() });
  cached = null;
  return email;
}

export async function disconnectGmail() {
  const st = await loadCaseMail();
  if (st.refreshToken) { try { await fetch(`${REVOKE}?token=${encodeURIComponent(decryptToken(st.refreshToken))}`, { method: 'POST', signal: AbortSignal.timeout(8000) }); } catch { /* already gone */ } }
  await saveCaseMail({ refreshToken: undefined, email: null, connectedAt: undefined });
  cached = null;
}

let cached: { token: string; exp: number } | null = null;
async function accessToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const client = gmailClient();
  if (!client) throw new GmailError('Google sign-in is not set up on the server yet.', 'not_configured');
  const st = await loadCaseMail();
  if (!st.refreshToken) throw new GmailError('The case mailbox is not connected.', 'not_connected');
  const r = await postForm(TOKEN, { refresh_token: decryptToken(st.refreshToken), client_id: client.id, client_secret: client.secret, grant_type: 'refresh_token' });
  if (!r.ok || !r.json.access_token) {
    if (r.json.error === 'invalid_grant') { await saveCaseMail({ refreshToken: undefined }); throw new GmailError('Mailbox access was withdrawn. Connect it again on the Cases page.', 'revoked'); }
    throw new GmailError(`Google refused: ${r.json.error_description ?? r.json.error}`, 'google');
  }
  cached = { token: r.json.access_token as string, exp: Date.now() + Number(r.json.expires_in ?? 3000) * 1000 };
  return cached.token;
}

async function api<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(15_000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new GmailError(`Gmail said: ${(j as { error?: { message?: string } }).error?.message ?? res.status}`, 'google');
  return j as T;
}

export async function listMessages(q: string, pageToken?: string, max = 25) {
  const p = new URLSearchParams({ q, maxResults: String(max) }); if (pageToken) p.set('pageToken', pageToken);
  const r = await api<{ messages?: { id: string }[]; nextPageToken?: string }>(`/messages?${p}`);
  return { ids: (r.messages ?? []).map((m) => m.id), next: r.nextPageToken ?? null };
}

interface Part { mimeType?: string; filename?: string; body?: { data?: string; attachmentId?: string; size?: number }; parts?: Part[]; headers?: { name: string; value: string }[] }
const filesOf = (p: Part): string[] => [...(p.filename ? [p.filename] : []), ...(p.parts ?? []).flatMap(filesOf)];
const b64 = (d: string) => Buffer.from(d.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
function textOf(p: Part, mime: string): string {
  if (p.mimeType === mime && p.body?.data) return b64(p.body.data);
  for (const c of p.parts ?? []) { const t = textOf(c, mime); if (t) return t; }
  return '';
}
const stripHtml = (h: string) => h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&quot;/g, "'");

export async function getMessage(id: string) {
  const m = await api<{ id: string; threadId: string; internalDate: string; payload: Part }>(`/messages/${id}?format=full`);
  const h = (n: string) => m.payload.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? '';
  const from = h('from'), fromEmail = (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();
  const fromName = from.replace(/<[^>]+>/, '').replace(/"/g, '').trim() || fromEmail;
  return { id: m.id, threadId: m.threadId, at: new Date(Number(m.internalDate)), subject: h('subject'), fromEmail, fromName, to: h('to'), cc: h('cc'), files: filesOf(m.payload), body: textOf(m.payload, 'text/plain') || stripHtml(textOf(m.payload, 'text/html')) };
}

/** A mail's attached files with their contents, up to `max` bytes each (bigger ones are left out). */
export async function getAttachments(id: string, wanted: (name: string) => boolean, max = 8 * 1024 * 1024): Promise<{ name: string; data: Buffer }[]> {
  const m = await api<{ payload: Part }>(`/messages/${id}?format=full`);
  const parts = (p: Part): Part[] => [p, ...(p.parts ?? []).flatMap(parts)];
  const out: { name: string; data: Buffer }[] = [];
  for (const p of parts(m.payload)) {
    if (!p.filename || !wanted(p.filename) || (p.body?.size ?? 0) > max) continue;
    const data = p.body?.data ?? (p.body?.attachmentId ? (await api<{ data?: string }>(`/messages/${id}/attachments/${p.body.attachmentId}`)).data : undefined);
    if (data) out.push({ name: p.filename, data: Buffer.from(data, 'base64url') });
  }
  return out;
}

/** A thread's messages, headers only (From, To, Cc), oldest first, with a short snippet each. */
export async function getThreadHeaders(threadId: string) {
  const t = await api<{ messages?: { id: string; internalDate: string; snippet?: string; payload: Part }[] }>(`/threads/${threadId}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject`);
  return (t.messages ?? []).map((m) => {
    const h = (n: string) => m.payload.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? '';
    const from = h('from');
    return { id: m.id, at: new Date(Number(m.internalDate)), fromEmail: (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase(), to: h('to'), cc: h('cc'), subject: h('subject'), snippet: m.snippet ?? '' };
  });
}
