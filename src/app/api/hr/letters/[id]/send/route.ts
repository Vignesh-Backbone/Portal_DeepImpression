import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { emailOf, requireHr } from '@/lib/hrLetters/access';
import { letterFile } from '@/lib/hrLetters/file';
import { hrMailbox, sendLetterEmail } from '@/lib/hrLetters/send';
import { letterDataSchema } from '@/lib/hrLetters/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Emails the letter as a PDF from HR's mailbox. Runs only when the mailbox owner presses Send on the confirm step
 * (`confirm: true`, with the recipient, subject and message they saw).
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireHr();
  if (error) return error;
  const mailbox = hrMailbox();
  if (!mailbox) return NextResponse.json({ error: 'HR’s mailbox is not connected to the portal yet, so letters cannot be emailed from here. Download the PDF and send it yourself.' }, { status: 409 });
  if (user.viewingAs || (await emailOf(user.id)) !== mailbox) return NextResponse.json({ error: `Letters are emailed from ${mailbox}. Only the person signed in with that address can send.` }, { status: 403 });

  const body = await req.json().catch(() => null) ?? {};
  const to = typeof body.to === 'string' ? body.to.trim() : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 200) : '';
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 5000) : '';
  if (body.confirm !== true) return NextResponse.json({ error: 'Confirm the send first.' }, { status: 400 });
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) return NextResponse.json({ error: 'Enter one email address to send to.' }, { status: 400 });
  if (!subject || !message) return NextResponse.json({ error: 'Add a subject and a message.' }, { status: 400 });

  const { id } = await ctx.params;
  const row = await prisma.hrLetter.findUnique({ where: { id }, select: { data: true, status: true } });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = letterDataSchema.safeParse(row.data);
  if (!parsed.success) return NextResponse.json({ error: 'The saved details are incomplete. Open the letter and save it again.' }, { status: 422 });

  const file = await letterFile(parsed.data, 'pdf');
  try {
    await sendLetterEmail({ to, subject, message, fromName: user.name, fileName: file.name, pdf: file.bytes });
  } catch (e) {
    console.error('HR letter email failed', e);
    return NextResponse.json({ error: 'The email could not be sent. Nothing was changed. Check the mailbox connection and try again.' }, { status: 502 });
  }
  const data = await prisma.hrLetter.update({
    where: { id }, data: { status: 'SENT', sentAt: new Date(), sentTo: to, sentByName: user.name },
    select: { id: true, status: true, sentAt: true, sentTo: true, sentByName: true },
  });
  return NextResponse.json({ data });
}
