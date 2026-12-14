import { NextResponse } from 'next/server';
import { AmazonApiError } from '../api';
import { ReadError } from '../read';

/** Turns an error from the Amazon change service into a response a person (or Claude) can act on. */
export function changeError(e: unknown, where: string) {
  if (e instanceof ReadError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof AmazonApiError) return NextResponse.json({ error: `Amazon: ${e.message}` }, { status: 502 });
  console.error(`amazon ${where}`, (e as Error).message);
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
}
