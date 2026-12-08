/** Turns saved or typed letter details into the finished file. */
import { NextResponse } from 'next/server';
import { letterDocx } from './docx';
import { letterPdf } from './pdf';
import { buildLetter, letterFileName } from './text';
import type { LetterData } from './types';

export async function letterFile(d: LetterData, format: 'pdf' | 'docx'): Promise<{ name: string; bytes: Buffer; type: string }> {
  const title = letterFileName(d), blocks = buildLetter(d);
  return format === 'pdf'
    ? { name: `${title}.pdf`, bytes: await letterPdf(blocks, d.kind, title), type: 'application/pdf' }
    : { name: `${title}.docx`, bytes: await letterDocx(blocks, d.kind, title), type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
}

export function fileResponse(f: { name: string; bytes: Buffer; type: string }, inline: boolean) {
  return new NextResponse(new Uint8Array(f.bytes), {
    headers: {
      'Content-Type': f.type,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'Cache-Control': 'private, no-store',
    },
  });
}
