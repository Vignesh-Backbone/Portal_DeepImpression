const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

export const clientInviteEmailSubject = (clientName: string) => `Your ${clientName ? `${clientName} ` : ''}dashboard from Backbone is ready`;

/** The first email a client gets: what the portal is, and the one-time link to choose a password. */
export function clientInviteEmailHtml(o: { name: string; clientName: string; link: string; loginUrl: string; hours: number }): string {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="font-family: Inter, Arial, sans-serif; background: #f8fafc; margin: 0; padding: 32px;">
  <div style="max-width: 520px; margin: 0 auto; background: #fff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
    <div style="background: #2B246D; padding: 24px 32px;">
      <p style="color: #fff; font-size: 18px; font-weight: 600; margin: 0;">Backbone</p>
    </div>
    <div style="padding: 32px;">
      <p style="font-size: 16px; font-weight: 600; color: #0f172a; margin: 0 0 8px;">Your client dashboard is ready</p>
      <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">Hi ${esc(o.name)},</p>
      <p style="font-size: 14px; color: #475569; margin: 0 0 24px;">
        Backbone has set up a login for you to see the ${esc(o.clientName)} dashboards. Choose a password to get started.
        This link works once and expires in ${o.hours} hours.
      </p>
      <a href="${o.link}" style="display: inline-block; background: #2B246D; color: #fff; text-decoration: none; padding: 10px 24px; border-radius: 8px; font-size: 14px; font-weight: 500;">Choose a password</a>
      <p style="font-size: 14px; color: #475569; margin: 24px 0 0;">
        After that, sign in any time at <a href="${o.loginUrl}" style="color: #2B246D;">${esc(o.loginUrl.replace(/^https?:\/\//, ''))}</a> with this email address.
        If the link has expired, use "Forgot password" on that page to get a new one.
      </p>
      <p style="font-size: 13px; color: #94a3b8; margin: 24px 0 0;">Sent by Backbone. If you were not expecting this, you can ignore it.</p>
    </div>
  </div>
</body>
</html>`;
}
