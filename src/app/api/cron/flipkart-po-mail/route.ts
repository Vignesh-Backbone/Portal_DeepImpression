import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { scanPoMail } from '@/lib/flipkartPo/mail';

export const maxDuration = 60;

/** Four times a day (9:50, 12:50, 15:50 and 18:50 IST): new Flipkart and Blinkit POs in the mails to info@. */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  try { return NextResponse.json(await scanPoMail()); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
}
