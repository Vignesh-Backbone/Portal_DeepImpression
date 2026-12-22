import nodemailer from 'nodemailer';
import { isStaging } from '@/lib/env';

export const EMAIL_FROM = process.env.SMTP_FROM || process.env.SMTP_USER || 'noreply@backboneindia.com';
/** The full sender line. SMTP_FROM may already be "Name <address>"; a bare address gets the company name. */
export const FROM_HEADER = EMAIL_FROM.includes('<') ? EMAIL_FROM : `Backbone <${EMAIL_FROM}>`;

function createTransport() {
  return nodemailer.createTransport({
    host:   process.env.SMTP_HOST,
    port:   Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true', // true for port 465, false for 587
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    // A slow or unreachable mail server must not hold a request open until the host kills it (nodemailer waits 2 minutes by default).
    connectionTimeout: 6000,
    greetingTimeout:   6000,
    socketTimeout:     10000,
  });
}

interface SendEmailOptions {
  to:      string;
  subject: string;
  html:    string;
  from?:   string;
  cc?:      string;
  replyTo?: string;
}

export async function sendEmail({ to, subject, html, from, cc, replyTo }: SendEmailOptions): Promise<void> {
  // The staging site never emails anyone (it runs on test data)
  if (isStaging()) { console.info('[staging] email not sent:', subject); return; }
  const transporter = createTransport();
  await transporter.sendMail({
    // SMTP_FROM may already be a full "Name <address>"; only add the name when it is a bare address
    from:    from ?? FROM_HEADER,
    to,
    ...(cc ? { cc } : {}),
    ...(replyTo ? { replyTo } : {}),
    subject,
    html,
  });
}
