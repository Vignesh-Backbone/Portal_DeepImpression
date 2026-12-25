/**
 * The invite as plain text, for a KAM to paste into WhatsApp or their own email: the one-time link to choose a
 * password, then how to sign in afterwards. Says the same as the invite email.
 */
export function clientInviteMessage(o: { name: string; clientName: string; email: string; link: string; loginUrl: string; hours: number }): string {
  const first = o.name.trim().split(/\s+/)[0] || 'there';
  const dashboards = o.clientName.trim() ? `the ${o.clientName.trim()} dashboards` : 'your dashboards';
  return [
    `Hi ${first},`,
    '',
    `Backbone has set up a login for you to see ${dashboards}. To get in:`,
    '',
    `1. Open this link and choose a password. It works once and expires in ${o.hours} hours:`,
    o.link,
    '',
    `2. After that, sign in any time at ${o.loginUrl} with your email address (${o.email}) and the password you chose.`,
    '',
    'If the link has expired, use "Forgot password" on the sign-in page to get a new one.',
  ].join('\n');
}
