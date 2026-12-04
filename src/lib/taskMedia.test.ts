import { describe, expect, it } from 'vitest';
import {
  CHUNK_BYTES, MAX_BYTES, contentRange, hasPending, insertToken, matchesMedia, mediaToken, pendingToken, plainDescription,
  sniffMedia, splitDescription, stripPending, validChunk, validateStart,
} from './taskMedia';

const bytes = (...n: number[]) => new Uint8Array([...n, ...new Array(16).fill(0)]);
const mp4 = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
const mov = new Uint8Array([0, 0, 0, 0x14, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20, 0, 0, 0, 0]);

describe('validateStart', () => {
  it('accepts a pasted screenshot', () => {
    const r = validateStart({ name: 'image.png', mimeType: 'image/png', size: 200_000 });
    expect(r).toMatchObject({ ok: true, kind: 'image', name: 'image.png' });
  });
  it('refuses types that are not pictures or videos', () => {
    for (const t of ['image/svg+xml', 'text/html', 'application/pdf', 'application/x-msdownload', '']) {
      expect(validateStart({ name: 'x', mimeType: t, size: 10 }).ok).toBe(false);
    }
  });
  it('refuses empty and oversized files, and says the limit', () => {
    expect(validateStart({ name: 'a.png', mimeType: 'image/png', size: 0 }).ok).toBe(false);
    const big = validateStart({ name: 'a.mp4', mimeType: 'video/mp4', size: MAX_BYTES.video + 1 });
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.error).toMatch(/300 MB/);
  });
  it('cleans the file name and gives a default', () => {
    expect(validateStart({ name: 'C:\\Users\\me\\shot.png', mimeType: 'image/png', size: 5 })).toMatchObject({ name: 'shot.png' });
    expect(validateStart({ name: '', mimeType: 'video/webm', size: 5 })).toMatchObject({ name: 'recording' });
  });
});

describe('sniffing', () => {
  it('recognises real files by their first bytes', () => {
    expect(sniffMedia(bytes(0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0))).toBe('image/png');
    expect(sniffMedia(bytes(0xff, 0xd8, 0xff))).toBe('image/jpeg');
    expect(sniffMedia(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe('video/webm');
    expect(sniffMedia(mp4)).toBe('video/mp4');
    expect(sniffMedia(mov)).toBe('video/quicktime');
  });
  it('does not trust the claimed type', () => {
    const html = new TextEncoder().encode('<script>alert(1)</script>');
    expect(matchesMedia(html, 'image/png')).toBe(false);
    expect(matchesMedia(bytes(0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0), 'video/mp4')).toBe(false);
    expect(matchesMedia(mp4, 'video/quicktime')).toBe(true); // same container
  });
});

describe('chunks', () => {
  it('builds the range header', () => {
    expect(contentRange(0, CHUNK_BYTES, 10_000_000)).toBe(`bytes 0-${CHUNK_BYTES - 1}/10000000`);
  });
  it('accepts whole blocks and a short last piece only', () => {
    expect(validChunk(0, CHUNK_BYTES, 10_000_000)).toBe(true);
    expect(validChunk(0, 1000, 10_000_000)).toBe(false); // short but not last
    expect(validChunk(9_999_000, 1000, 10_000_000)).toBe(true); // last
    expect(validChunk(0, 1000, 1000)).toBe(true); // a small picture is one piece
    expect(validChunk(0, CHUNK_BYTES + 262_144, 99_999_999)).toBe(false); // too big for one request
    expect(validChunk(9_999_500, 1000, 10_000_000)).toBe(false); // runs past the end
    expect(validChunk(-1, 10, 100)).toBe(false);
  });
});

describe('description text', () => {
  const id = 'cmwn88ae50005ubs2qiah5e89';
  it('round-trips pictures and videos in the middle of text', () => {
    const text = `Look at this\n${mediaToken('image', id)}\nand this\n${mediaToken('video', id)}`;
    const parts = splitDescription(text);
    expect(parts.map((p) => p.type)).toEqual(['text', 'media', 'text', 'media']);
    expect(parts[1]).toEqual({ type: 'media', kind: 'image', id });
    expect(parts[3]).toEqual({ type: 'media', kind: 'video', id });
  });
  it('leaves ordinary text alone', () => {
    expect(splitDescription('plain [[not a token]] text')).toEqual([{ type: 'text', text: 'plain [[not a token]] text' }]);
  });
  it('makes a short line for cards and search', () => {
    expect(plainDescription(`Fix the banner ${mediaToken('image', id)}\n  please`)).toBe('Fix the banner [image] please');
    expect(plainDescription(null)).toBe('');
  });
  it('inserts a token on its own line at the caret', () => {
    expect(insertToken('', 0, '[[img:x]]')).toEqual({ text: '[[img:x]]', caret: 9 });
    expect(insertToken('Hello world', 5, 'T').text).toBe('Hello\nT\n world');
    expect(insertToken('Hello\n', 6, 'T').text).toBe('Hello\nT');
    expect(insertToken('abc', 99, 'T').text).toBe('abc\nT');
  });
  it('drops unfinished uploads before saving', () => {
    const t = `A\n${pendingToken('k1-2')}\nB`;
    expect(hasPending(t)).toBe(true);
    expect(hasPending(stripPending(t))).toBe(false);
    expect(stripPending(t)).not.toContain('uploading');
  });
});
