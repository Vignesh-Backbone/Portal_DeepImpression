const wrap = (inner: string) => `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="font-family: Inter, Arial, sans-serif; background: #f8fafc; margin: 0; padding: 32px;">
  <div style="max-width: 520px; margin: 0 auto; background: #fff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
    <div style="background: #2B246D; padding: 24px 32px;">
      <p style="color: #fff; font-size: 18px; font-weight: 600; margin: 0;">Backbone Dungeon</p>
    </div>
    <div style="padding: 32px;">${inner}
      <p style="font-size: 13px; color: #94a3b8; margin: 24px 0 0;">This is an automated message from Backbone Dungeon. Please do not reply.</p>
    </div>
  </div>
</body>
</html>`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** The email with the reset link. */
export function resetLinkEmailHtml(opts: { name: string; link: string; minutes: number }): string {
  return wrap(`
      <p style="font-size: 16px; font-weight: 600; color: #0f172a; margin: 0 0 8px;">Reset your password</p>
      <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">Hi ${esc(opts.name)},</p>
      <p style="font-size: 14px; color: #475569; margin: 0 0 24px;">
        Someone asked to reset the password for your Backbone Dungeon account. Click the button to choose a new one.
        The link works once and expires in ${opts.minutes} minutes.
      </p>
      <a href="${opts.link}" style="display: inline-block; background: #2B246D; color: #fff; text-decoration: none; padding: 10px 24px; border-radius: 8px; font-size: 14px; font-weight: 500;">Choose a new password</a>
      <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 12px; margin-top: 24px;">
        <p style="margin: 0; font-size: 13px; color: #991b1b;">If you did not ask for this, ignore this email. Your password stays the same.</p>
      </div>`);
}
export const resetLinkEmailSubject = () => 'Reset your Backbone Dungeon password';

/** Sent after a password was changed through the link, so the owner knows. */
export function passwordChangedEmailHtml(opts: { name: string; loginUrl: string }): string {
  return wrap(`
      <p style="font-size: 16px; font-weight: 600; color: #0f172a; margin: 0 0 8px;">Your password was changed</p>
      <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">Hi ${esc(opts.name)},</p>
      <p style="font-size: 14px; color: #475569; margin: 0 0 24px;">The password for your Backbone Dungeon account was just changed using a reset link.</p>
      <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 12px; margin-bottom: 24px;">
        <p style="margin: 0; font-size: 13px; color: #991b1b;">If this was not you, tell your administrator straight away.</p>
      </div>
      <a href="${opts.loginUrl}" style="display: inline-block; background: #2B246D; color: #fff; text-decoration: none; padding: 10px 24px; border-radius: 8px; font-size: 14px; font-weight: 500;">Sign in</a>`);
}
export const passwordChangedEmailSubject = () => 'Your Backbone Dungeon password was changed';
