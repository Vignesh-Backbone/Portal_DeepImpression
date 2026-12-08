/**
 * Emails an HR letter from HR's own mailbox (HR_SMTP_USER), not the portal's general sender.
 * Only the person signed in with that address can send, and only after confirming on the page.
 */
import nodemailer from 'nodemailer';
import { isStaging } from '@/lib/env';

/** HR's mailbox address, or null while it is not connected. */
export function hrMailbox(): string | null {
  const user = (process.env.HR_SMTP_USER ?? '').trim().toLowerCase();
  return user && process.env.HR_SMTP_PASS ? user : null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function sendLetterEmail(o: { to: string; subject: string; message: string; fromName: string; fileName: string; pdf: Buffer }): Promise<void> {
  const from = hrMailbox();
  if (!from) throw new Error('HR mailbox is not connected.');
  if (isStaging()) { console.info('[staging] HR letter not sent:', o.subject); return; }
  const transport = nodemailer.createTransport({
    host: process.env.HR_SMTP_HOST || process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.HR_SMTP_PORT ?? process.env.SMTP_PORT ?? 587),
    secure: (process.env.HR_SMTP_PORT ?? process.env.SMTP_PORT) === '465',
    auth: { user: process.env.HR_SMTP_USER, pass: process.env.HR_SMTP_PASS },
    connectionTimeout: 6000, greetingTimeout: 6000, socketTimeout: 20000,
  });
  await transport.sendMail({
    from: { name: o.fromName, address: from },
    to: o.to,
    subject: o.subject,
    text: o.message,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#222">${esc(o.message).replace(/\n/g, '<br>')}</div>`,
    attachments: [{ filename: o.fileName, content: o.pdf, contentType: 'application/pdf' }],
  });
}
