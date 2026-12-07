// Emails for client approval requests: the link itself, the sign-in code, and the receipt after an answer.

const wrap = (inner: string) => `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="font-family: Inter, Arial, sans-serif; background: #f8fafc; margin: 0; padding: 32px;">
  <div style="max-width: 520px; margin: 0 auto; background: #fff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
    <div style="background: #2B246D; padding: 24px 32px;">
      <p style="color: #fff; font-size: 18px; font-weight: 600; margin: 0;">Backbone</p>
    </div>
    <div style="padding: 32px;">${inner}
    </div>
  </div>
</body>
</html>`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const p = (t: string) => `<p style="font-size: 14px; color: #475569; margin: 0 0 16px;">${t}</p>`;
const button = (href: string, label: string) =>
  `<a href="${href}" style="display: inline-block; background: #2B246D; color: #fff; text-decoration: none; padding: 10px 24px; border-radius: 8px; font-size: 14px; font-weight: 500;">${label}</a>`;

export function requestLinkEmail(o: { toName: string | null; fromName: string; clientName: string; title: string; link: string; expires: string }) {
  return {
    subject: `Approval needed: ${o.title}`,
    html: wrap(`
      <p style="font-size: 16px; font-weight: 600; color: #0f172a; margin: 0 0 8px;">${esc(o.title)}</p>
      ${p(`Hi ${esc(o.toName || 'there')},`)}
      ${p(`${esc(o.fromName)} from Backbone has shared something for ${esc(o.clientName)} to approve, with the workings attached. Open it to review and give your answer.`)}
      ${button(o.link, 'Review and approve')}
      <p style="font-size: 13px; color: #94a3b8; margin: 24px 0 0;">The link works once and expires on ${esc(o.expires)}. Please don't forward it.</p>`),
  };
}

export function otpEmail(o: { code: string; title: string; minutes: number }) {
  return {
    subject: `${o.code} is your Backbone approval code`,
    html: wrap(`
      ${p(`Your code to confirm your answer on <b>${esc(o.title)}</b>:`)}
      <p style="font-size: 32px; letter-spacing: 6px; font-weight: 700; color: #0f172a; margin: 0 0 16px;">${o.code}</p>
      <p style="font-size: 13px; color: #94a3b8; margin: 0;">It expires in ${o.minutes} minutes. If you didn't ask for it, ignore this email.</p>`),
  };
}

export function receiptEmail(o: { name: string; decision: string; title: string; clientName: string; at: string; comment: string | null }) {
  return {
    subject: `Your answer on "${o.title}": ${o.decision}`,
    html: wrap(`
      ${p(`Hi ${esc(o.name)},`)}
      ${p(`This confirms your answer for ${esc(o.clientName)}:`)}
      <table style="font-size: 14px; color: #0f172a; border-collapse: collapse; margin: 0 0 16px;">
        <tr><td style="padding: 4px 16px 4px 0; color: #64748b;">Request</td><td>${esc(o.title)}</td></tr>
        <tr><td style="padding: 4px 16px 4px 0; color: #64748b;">Answer</td><td><b>${esc(o.decision)}</b></td></tr>
        <tr><td style="padding: 4px 16px 4px 0; color: #64748b;">When</td><td>${esc(o.at)}</td></tr>
        ${o.comment ? `<tr><td style="padding: 4px 16px 4px 0; color: #64748b; vertical-align: top;">Your note</td><td style="white-space: pre-line;">${esc(o.comment)}</td></tr>` : ''}
      </table>
      <p style="font-size: 13px; color: #94a3b8; margin: 0;">If you didn't give this answer, reply to your Backbone account manager straight away.</p>`),
  };
}
