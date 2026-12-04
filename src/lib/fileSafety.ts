// Uploads: the browser says what a file is, but it can lie. Look at the first bytes to see what it really is,
// and never put a person-supplied filename into a storage path unchanged.

export type SniffedKind = 'jpeg' | 'png' | 'webp' | 'gif' | 'pdf' | 'ole' | 'zip' | null;

export function sniffFile(buf: Uint8Array): SniffedKind {
  const b = (i: number) => buf[i];
  if (buf.length >= 3 && b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'jpeg';
  if (buf.length >= 8 && b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'png';
  if (buf.length >= 12 && b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return 'webp';
  if (buf.length >= 6 && b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38) return 'gif';
  if (buf.length >= 5 && b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46 && b(4) === 0x2d) return 'pdf';
  if (buf.length >= 8 && b(0) === 0xd0 && b(1) === 0xcf && b(2) === 0x11 && b(3) === 0xe0) return 'ole'; // old .doc
  if (buf.length >= 4 && b(0) === 0x50 && b(1) === 0x4b && b(2) === 0x03 && b(3) === 0x04) return 'zip'; // .docx
  return null;
}

const KIND_FOR_MIME: Record<string, SniffedKind[]> = {
  'image/jpeg': ['jpeg'], 'image/png': ['png'], 'image/webp': ['webp'], 'image/gif': ['gif'],
  'application/pdf': ['pdf'],
  'application/msword': ['ole'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['zip'],
};

/** Does the content really match the type the browser claimed? */
export function contentMatchesType(buf: Uint8Array, declaredMime: string): boolean {
  const allowed = KIND_FOR_MIME[declaredMime];
  if (!allowed) return false;
  return allowed.includes(sniffFile(buf));
}

/** A filename that is safe to put in a storage path or a download header. */
export function safeFileName(name: string, fallback = 'file'): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const cleaned = base.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '').replace(/_+/g, '_').slice(0, 80);
  return cleaned || fallback;
}
