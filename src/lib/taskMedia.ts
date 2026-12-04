// Screenshots and screen recordings pasted into a task description. Pure rules (no database, no network) so they are
// easy to test: what may be uploaded, how big, how a file is recognised by its first bytes, and how a picture or
// video is written inside the description text.

export type MediaKind = 'image' | 'video';

/** Each upload piece. A multiple of 256 KiB (Google's rule) and well under the ~4.5 MB a single request may carry. */
export const CHUNK_BYTES = 3 * 1024 * 1024;
export const CHUNK_MULTIPLE = 256 * 1024;

export const MAX_BYTES: Record<MediaKind, number> = { image: 25 * 1024 * 1024, video: 300 * 1024 * 1024 };

const ALLOWED: Record<string, MediaKind> = {
  'image/png': 'image', 'image/jpeg': 'image', 'image/webp': 'image', 'image/gif': 'image',
  'video/mp4': 'video', 'video/webm': 'video', 'video/quicktime': 'video',
};

export const ACCEPT_ATTR = Object.keys(ALLOWED).join(',');

export const kindOfMime = (mime: string): MediaKind | null => ALLOWED[mime.toLowerCase()] ?? null;

export const formatBytes = (n: number): string =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

export function validateStart(input: { name?: unknown; mimeType?: unknown; size?: unknown }): { ok: true; kind: MediaKind; name: string; mimeType: string; size: number } | { ok: false; error: string } {
  const mimeType = typeof input.mimeType === 'string' ? input.mimeType.toLowerCase() : '';
  const size = typeof input.size === 'number' ? input.size : NaN;
  const kind = kindOfMime(mimeType);
  if (!kind) return { ok: false, error: 'Only PNG, JPG, WebP, GIF pictures and MP4, WebM or MOV videos can be added.' };
  if (!Number.isInteger(size) || size < 1) return { ok: false, error: 'That file is empty.' };
  if (size > MAX_BYTES[kind]) return { ok: false, error: `${kind === 'image' ? 'Pictures' : 'Videos'} can be up to ${formatBytes(MAX_BYTES[kind])}. This one is ${formatBytes(size)}.` };
  const name = (typeof input.name === 'string' ? input.name : '').split(/[\\/]/).pop()?.trim().slice(0, 120) || (kind === 'image' ? 'screenshot' : 'recording');
  return { ok: true, kind, name, mimeType, size };
}

/** What the first bytes of a file say it is. The browser's claimed type is not trusted. */
export function sniffMedia(buf: Uint8Array): string | null {
  const b = (i: number) => buf[i];
  if (buf.length >= 8 && b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'image/png';
  if (buf.length >= 3 && b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return 'image/webp';
  if (buf.length >= 6 && b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38) return 'image/gif';
  if (buf.length >= 4 && b(0) === 0x1a && b(1) === 0x45 && b(2) === 0xdf && b(3) === 0xa3) return 'video/webm';
  if (buf.length >= 12 && b(4) === 0x66 && b(5) === 0x74 && b(6) === 0x79 && b(7) === 0x70) { // "ftyp"
    return b(8) === 0x71 && b(9) === 0x74 ? 'video/quicktime' : 'video/mp4'; // "qt" brand = MOV
  }
  return null;
}

/** MP4 and MOV share a container, so either name is fine for either; every other type must match exactly. */
export function matchesMedia(buf: Uint8Array, declared: string): boolean {
  const real = sniffMedia(buf);
  if (!real) return false;
  const d = declared.toLowerCase();
  if (real === d) return true;
  return (real === 'video/mp4' || real === 'video/quicktime') && (d === 'video/mp4' || d === 'video/quicktime');
}

/** The Content-Range header for one piece: "bytes 0-3145727/9000000". */
export const contentRange = (start: number, length: number, total: number): string => `bytes ${start}-${start + length - 1}/${total}`;

/** Can this piece be accepted? Every piece but the last must be a whole number of 256 KiB blocks. */
export function validChunk(start: number, length: number, total: number): boolean {
  if (!Number.isInteger(start) || !Number.isInteger(length) || start < 0 || length < 1 || length > CHUNK_BYTES) return false;
  if (start + length > total) return false;
  const last = start + length === total;
  return last || length % CHUNK_MULTIPLE === 0;
}

// ── Inside the description text ────────────────────────────────────────────────

const TOKEN = /\[\[(img|vid):([a-z0-9]{8,40})\]\]/gi;
const PENDING = /\[\[uploading:[a-z0-9-]{4,40}\]\]/gi;

export const mediaToken = (kind: MediaKind, id: string): string => `[[${kind === 'image' ? 'img' : 'vid'}:${id}]]`;
export const pendingToken = (key: string): string => `[[uploading:${key}]]`;

export type DescriptionPart = { type: 'text'; text: string } | { type: 'media'; kind: MediaKind; id: string };

/** Splits a description into plain text and the pictures/videos placed in it. */
export function splitDescription(text: string): DescriptionPart[] {
  const parts: DescriptionPart[] = [];
  let last = 0;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    if (m.index > last) parts.push({ type: 'text', text: text.slice(last, m.index) });
    parts.push({ type: 'media', kind: m[1].toLowerCase() === 'img' ? 'image' : 'video', id: m[2] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ type: 'text', text: text.slice(last) });
  return parts;
}

/** The description as a short plain line (for cards, search and notifications): pictures become "[image]". */
export function plainDescription(text: string | null | undefined): string {
  return (text ?? '').replace(TOKEN, (_m, k: string) => (k.toLowerCase() === 'img' ? '[image]' : '[video]')).replace(PENDING, '').replace(/\s+/g, ' ').trim();
}

/** Puts a token into the text at the caret, on its own line. Returns the new text and where the caret should go. */
export function insertToken(text: string, caret: number, token: string): { text: string; caret: number } {
  const at = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, at), after = text.slice(at);
  const lead = before && !before.endsWith('\n') ? '\n' : '';
  const tail = after && !after.startsWith('\n') ? '\n' : '';
  const inserted = `${lead}${token}${tail}`;
  return { text: before + inserted + after, caret: before.length + inserted.length };
}

/** Removes any "uploading…" placeholders (an upload that did not finish must never be saved). */
export const stripPending = (text: string): string => text.replace(PENDING, '').replace(/\n{3,}/g, '\n\n');
export const hasPending = (text: string): boolean => { PENDING.lastIndex = 0; return PENDING.test(text); };
