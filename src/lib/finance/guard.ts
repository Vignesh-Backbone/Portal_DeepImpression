import { NextResponse } from 'next/server';
import { getStore } from '@/lib/finance/store';
import { LedgerError } from '@/lib/finance/ledger';
import { DriveError } from '@/lib/google/drive';

/** If the finance store (Google Drive) cannot be used right now, a 503 with the reason in plain words. */
export async function storeProblem(): Promise<NextResponse | null> {
  const r = await getStore().ready();
  return r.ok ? null : NextResponse.json({ error: r.reason, storeProblem: true }, { status: 503 });
}

/** Turns an error from saving into a reply the page can show. Never leaks internals for unexpected errors. */
export function failure(e: unknown): NextResponse {
  if (e instanceof LedgerError) return NextResponse.json({ error: e.message }, { status: 400 });
  if (e instanceof DriveError) return NextResponse.json({ error: `Google Drive problem: ${e.message}`, storeProblem: true }, { status: 502 });
  console.error('finance request failed', e);
  return NextResponse.json({ error: 'Something went wrong. Nothing was changed. Please try again.' }, { status: 500 });
}
