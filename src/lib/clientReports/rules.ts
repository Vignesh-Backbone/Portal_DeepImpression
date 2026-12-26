import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';

// Client reports: the rules that need no database, so they can be tested on their own.
// A report is one HTML dashboard plus its Excel workbooks. The brand opens it at /r/<token>; the dashboard itself and
// its workbooks are then served from /r/<token>/v/<pass>/..., where <pass> is a signed, short-lived stamp.

/** One upload request stays under Vercel's 4.5 MB body limit. */
export const PIECE_MAX = 3_800_000;
/** The largest single file (it arrives in pieces of PIECE_MAX). */
export const FILE_MAX = 16 * 1024 * 1024;
export const MAX_WORKBOOKS = 12;
export const UPLOAD_MINUTES = 15;
export const VIEW_MINUTES = 15;
export const ACCESS_HOURS = 12;
export const MAX_WRONG_PER_VISITOR = 5;
export const MAX_WRONG_PER_REPORT = 40;

// ── Which clients have Reports ───────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * Reports are switched on client by client. The list is CLIENT_REPORTS_CLIENTS (comma separated names, or * for all);
 * left unset it is Bharat Roots only. Staging has made-up clients, so there every client has it.
 */
export function reportsEnabled(clientName: string, setting: string | undefined, staging: boolean): boolean {
  if (staging) return true;
  const names = (setting?.trim() ? setting : 'Bharat Roots').split(',').map((s) => s.trim()).filter(Boolean);
  if (names.includes('*')) return true;
  const me = norm(clientName);
  return !!me && names.some((n) => norm(n) === me);
}

/**
 * Clients whose own page (after signing in to Desk) shows their published reports and nothing else: no sales, cases,
 * daily work or wins. The list is CLIENT_REPORTS_ONLY_CLIENTS (comma separated names); left unset it is Bharat Roots.
 * Vineeth, 26 Dec 2026: "only PnL to be shown to them".
 */
export function reportsOnly(clientName: string, setting: string | undefined): boolean {
  const names = (setting?.trim() ? setting : 'Bharat Roots').split(',').map((s) => s.trim()).filter(Boolean);
  const me = norm(clientName);
  return !!me && names.some((n) => norm(n) === me);
}

/** How long the address a signed-in client is sent to keeps working. */
export const CLIENT_VIEW_MINUTES = 60;

// ── Files ────────────────────────────────────────────────────────────────────

export type FileKind = 'html' | 'xlsx';
export interface PlannedFile { kind: FileKind; name: string; size: number }

/** A name that is safe in an address and a download header, keeping its ending. Spaces stay: workbooks are linked by name. */
export function cleanName(raw: string): string {
  const base = (raw.split(/[\\/]/).pop() ?? '').normalize('NFC').replace(/[\u0000-\u001f"<>|:*?#%]+/g, ' ').replace(/\s+/g, ' ').trim();
  return base.replace(/^\.+/, '').slice(0, 120);
}

/** Checks what someone is about to upload: exactly one .html, any .xlsx beside it, nothing else, within the size limit. */
export function planUpload(input: unknown): { files: PlannedFile[]; error?: undefined } | { error: string; files?: undefined } {
  if (!Array.isArray(input) || input.length === 0) return { error: 'Choose the dashboard HTML file (and its Excel files, if any).' };
  if (input.length > MAX_WORKBOOKS + 1) return { error: `At most ${MAX_WORKBOOKS} Excel files can go with one dashboard.` };
  const files: PlannedFile[] = [];
  const seen = new Set<string>();
  for (const f of input as { name?: unknown; size?: unknown }[]) {
    const name = typeof f?.name === 'string' ? cleanName(f.name) : '';
    const size = typeof f?.size === 'number' && Number.isInteger(f.size) ? f.size : -1;
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    if (!name || name === `.${ext}`) return { error: 'A file has no name.' };
    if (ext !== 'html' && ext !== 'xlsx') return { error: `"${name}" is not allowed: only .html and .xlsx files are accepted.` };
    if (size <= 0) return { error: `"${name}" is empty.` };
    if (size > FILE_MAX) return { error: `"${name}" is larger than ${Math.round(FILE_MAX / 1024 / 1024)} MB.` };
    if (name.toLowerCase() === 'index.html' && ext !== 'html') return { error: 'A file has a reserved name.' };
    if (seen.has(name.toLowerCase())) return { error: `Two files are called "${name}".` };
    seen.add(name.toLowerCase());
    files.push({ kind: ext, name, size });
  }
  const pages = files.filter((f) => f.kind === 'html').length;
  if (pages !== 1) return { error: pages === 0 ? 'The dashboard HTML file is missing.' : 'Only one HTML file can be in a version.' };
  return { files };
}

/** An .xlsx is a zip: it starts with "PK\x03\x04". */
export const looksLikeXlsx = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

/** A web page is text and says so near its start. (A renamed zip, image or program is refused.) */
export function looksLikeHtml(b: Uint8Array): boolean {
  const head = Buffer.from(b.subarray(0, 4096));
  if (head.includes(0)) return false;
  return /<!doctype html|<html[\s>]/i.test(head.toString('utf8'));
}

export const mimeOf = (kind: FileKind) => kind === 'html' ? 'text/html; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** "2026-11" or nothing. */
export const cleanMonth = (v: unknown): string | null => typeof v === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(v) ? v : null;

// ── The link ─────────────────────────────────────────────────────────────────

export type LinkState = 'LIVE' | 'OFF' | 'EXPIRED' | 'ARCHIVED' | 'NOTHING_PUBLISHED';

export function linkState(r: { status: string; linkOff: boolean; expiresAt: Date | null; currentVersionId: string | null }, now = new Date()): LinkState {
  if (r.status !== 'ACTIVE') return 'ARCHIVED';
  if (r.linkOff) return 'OFF';
  if (r.expiresAt && r.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
  if (!r.currentVersionId) return 'NOTHING_PUBLISHED';
  return 'LIVE';
}

export const LINK_STATE_LABEL: Record<LinkState, string> = {
  LIVE: 'Link is on', OFF: 'Link is turned off', EXPIRED: 'Link has expired', ARCHIVED: 'Archived', NOTHING_PUBLISHED: 'Nothing published yet',
};

export const TOKEN_RE = /^[A-Za-z0-9_-]{40,50}$/;
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
/** 256 random bits: nothing about the client or a running number is in it. */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

/** A password a person can read out on a call: four groups of four, no look-alike letters. */
export function newPassword(): string {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join('')).join('-');
}

// ── Signed stamps ────────────────────────────────────────────────────────────

const mac = (secret: string, text: string) => createHmac('sha256', `client-reports:${secret}`).update(text).digest('base64url');
const sameText = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export interface ViewPass { versionId: string; preview: boolean; expired: boolean; /** When the stamp runs out (ms). */ until: number }

/** The stamp in /r/<token>/v/<pass>/...: which version, until when, and whether it is a staff preview. */
export function signView(versionId: string, preview: boolean, secret: string, now = Date.now(), minutes = VIEW_MINUTES): string {
  const body = `${versionId}.${Math.floor(now / 1000 + minutes * 60).toString(36)}.${preview ? 'p' : 'c'}`;
  return `${body}.${mac(secret, body)}`;
}

/** Null when the stamp was not made by Desk. `expired` is true when it was, but its time is up. */
export function readView(pass: string, secret: string, now = Date.now()): ViewPass | null {
  const m = /^([a-z0-9]{10,40})\.([a-z0-9]{4,10})\.([pc])\.([A-Za-z0-9_-]{43})$/.exec(pass);
  if (!m || !sameText(mac(secret, `${m[1]}.${m[2]}.${m[3]}`), m[4])) return null;
  return { versionId: m[1], preview: m[3] === 'p', expired: parseInt(m[2], 36) * 1000 <= now, until: parseInt(m[2], 36) * 1000 };
}

/** What changes when the link or its password is replaced: an older "already let in" cookie stops counting. */
export const lockVersion = (r: { tokenHash: string; passwordHash: string | null }) => createHash('sha256').update(`${r.tokenHash}:${r.passwordHash ?? ''}`).digest('base64url').slice(0, 16);

export const accessCookieName = (reportId: string) => `cr_${reportId}`;

/** The cookie a browser gets once it has opened the link (and given the password, when there is one). */
export function signAccess(r: { id: string; tokenHash: string; passwordHash: string | null }, secret: string, now = Date.now(), hours = ACCESS_HOURS): string {
  const body = `${Math.floor(now / 1000 + hours * 3600).toString(36)}.${lockVersion(r)}`;
  return `${body}.${mac(secret, `${r.id}.${body}`)}`;
}

export function accessOk(value: string | undefined, r: { id: string; tokenHash: string; passwordHash: string | null }, secret: string, now = Date.now()): boolean {
  const m = /^([a-z0-9]{4,10})\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})$/.exec(value ?? '');
  if (!m || !sameText(mac(secret, `${r.id}.${m[1]}.${m[2]}`), m[3])) return false;
  return m[2] === lockVersion(r) && parseInt(m[1], 36) * 1000 > now;
}

// ── The brand's own fixed costs ──────────────────────────────────────────────

export const MAX_COST_HEADS = 40;
export interface CostHead { name: string; amounts: Record<string, number> }
export interface ReportCosts { heads: CostHead[] }

/**
 * What a brand typed into the "Your costs" tab of its dashboard: expense heads it names itself (rent, salaries...) and
 * an amount for each month. Everything is checked here, because it arrives from a page Desk does not trust.
 */
export function cleanCosts(input: unknown): ReportCosts | null {
  const heads = (input as { heads?: unknown } | null)?.heads;
  if (!Array.isArray(heads) || heads.length > MAX_COST_HEADS) return null;
  const out: CostHead[] = []; const seen = new Set<string>();
  for (const h of heads as { name?: unknown; amounts?: unknown }[]) {
    const name = typeof h?.name === 'string' ? h.name.normalize('NFC').replace(/[\u0000-\u001f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    if (!name || seen.has(name.toLowerCase())) return null;
    seen.add(name.toLowerCase());
    const amounts: Record<string, number> = {};
    if (h.amounts && typeof h.amounts === 'object' && !Array.isArray(h.amounts)) {
      const entries = Object.entries(h.amounts as Record<string, unknown>);
      if (entries.length > 120) return null;
      for (const [month, v] of entries) {
        if (!cleanMonth(month) || typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e10) return null;
        if (v > 0) amounts[month] = Math.round(v * 100) / 100;
      }
    }
    out.push({ name, amounts });
  }
  return { heads: out };
}

/** A stamp that ran out keeps working for the costs for this long, so a page left open can still save. */
export const COSTS_GRACE_HOURS = 12;

// ── How the files are sent ───────────────────────────────────────────────────

/**
 * The dashboard is a page with scripts in it, so it is never trusted. "sandbox" without allow-same-origin gives it an
 * origin of its own: its scripts cannot read Desk's cookies or storage, and a request they make to Desk carries no
 * sign-in. Scripts, downloads (the Excel button), print and new tabs still work.
 */
// NOTE: next.config.mjs sets this header for /r/<token>/v/... (its headers replace a route's); keep both the same.
export const SANDBOX_CSP = "sandbox allow-scripts allow-downloads allow-modals allow-popups allow-popups-to-escape-sandbox; frame-ancestors 'none'; object-src 'none'";

/** On everything a brand can reach: not for search engines, not kept by anything in between. */
export const PRIVATE_HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

// ── Beebi inside the dashboard ──────────────────────────────────────────────────────────────────────────────────────
/** Questions a day, per report, shared by everyone who opens it. Each one costs money. */
export const ASK_DAILY = 30;
export const ASK_CONTEXT_MAX = 40_000;
export const ASK_QUESTION_MAX = 600;
export type AskTurn = { role: 'user' | 'assistant'; text: string };

/** What the dashboard sends to ask Beebi: its own figures as text, and the chat so far. Null on anything else. */
export function cleanAsk(input: unknown): { context: string; turns: AskTurn[] } | null {
  if (!input || typeof input !== 'object') return null;
  const { context, turns } = input as { context?: unknown; turns?: unknown };
  if (typeof context !== 'string' || !context.trim() || context.length > ASK_CONTEXT_MAX) return null;
  if (!Array.isArray(turns) || !turns.length || turns.length > 40) return null;
  const out: AskTurn[] = [];
  for (const t of turns) {
    if (!t || typeof t !== 'object') return null;
    const { role, text } = t as { role?: unknown; text?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof text !== 'string' || !text.trim()) return null;
    if (text.length > (role === 'user' ? ASK_QUESTION_MAX : 6000)) return null;
    out.push({ role, text: text.trim() });
  }
  if (out.at(-1)!.role !== 'user') return null;
  // the last few turns are enough to follow "and for October?"; the first one sent must be a question
  let recent = out.slice(-7);
  while (recent[0].role !== 'user') recent = recent.slice(1);
  return { context: context.trim(), turns: recent };
}
