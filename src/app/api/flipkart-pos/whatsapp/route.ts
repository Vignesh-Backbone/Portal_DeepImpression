import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { PoError } from '@/lib/flipkartPo/server';
import { fetchWaFile, takeWaFile } from '@/lib/flipkartPo/whatsapp';
import { WA_PO_GROUPS } from '@/lib/flipkartPo/rules';

export const maxDuration = 120;

/**
 * Called by the n8n WhatsApp workflow for each group message that carries a file. Needs the shared secret in the
 * x-capture-key header (PO_WHATSAPP_SECRET). Desk fetches the file from the listener itself (mediaUrl), or takes it
 * in the call (dataBase64, for a listener that sends the file with the message).
 */
const body = z.object({
  messageId: z.string().min(4).max(300),
  groupId: z.string().min(4).max(100),
  sender: z.string().max(200).nullish(),
  caption: z.string().max(4000).nullish(),
  /** seconds or milliseconds since 1970 */
  timestamp: z.number().positive().nullish(),
  fileName: z.string().max(300).nullish(),
  mediaUrl: z.string().max(2000).nullish(),
  dataBase64: z.string().max(6_000_000).nullish(),
});

function allowed(req: Request) {
  const secret = process.env.PO_WHATSAPP_SECRET ?? '';
  const got = req.headers.get('x-capture-key') ?? '';
  if (secret.length < 24 || got.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(secret));
}

export async function POST(req: Request) {
  if (!allowed(req)) return NextResponse.json({ error: 'Not allowed.' }, { status: 401 });
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const d = p.data;
  if (!WA_PO_GROUPS[d.groupId]) return NextResponse.json({ data: { taken: false, why: 'not a PO group' } });
  const ts = d.timestamp ? (d.timestamp < 1e12 ? d.timestamp * 1000 : d.timestamp) : Date.now();
  let data: Buffer | null = null, noFile: string | null = null;
  try {
    if (d.dataBase64) data = Buffer.from(d.dataBase64, 'base64');
    else if (d.mediaUrl) data = await fetchWaFile(d.mediaUrl);
    else noFile = 'The listener sent the message without its file.';
  } catch (e) { noFile = e instanceof PoError ? e.message : 'The file could not be fetched from the listener.'; console.error('po whatsapp fetch', d.messageId, (e as Error).message); }
  try {
    return NextResponse.json({ data: await takeWaFile({ messageId: d.messageId, groupId: d.groupId, sender: d.sender, caption: d.caption, sentAt: new Date(ts), fileName: d.fileName, data, noFile }) });
  } catch (e) {
    console.error('po whatsapp', d.messageId, (e as Error).message);
    return NextResponse.json({ error: e instanceof PoError ? e.message : 'Could not take the file.' }, { status: e instanceof PoError ? e.status : 500 });
  }
}
