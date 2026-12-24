import { NextResponse } from 'next/server';
import { scanPoMail } from '@/lib/flipkartPo/mail';
import { bad, requirePos } from '@/lib/flipkartPo/server';

export const maxDuration = 60;

/** "Check mail now": reads the last month of mails to info@ for Flipkart and Blinkit POs, a few at each press. */
export async function POST() {
  const { error } = await requirePos(true);
  if (error) return error;
  try {
    const data = await scanPoMail(30);
    return data.skipped ? bad(data.skipped, 503) : NextResponse.json({ data });
  } catch (e) { console.error('flipkart po scan', (e as Error).message); return bad('The mailbox could not be read. Try again in a few minutes.', 502); }
}
