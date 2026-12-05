/** What the portal's email sending is set up with (never the password), and plain-English errors. */
export function emailSetup(env: Record<string, string | undefined> = process.env) {
  const host = env.SMTP_HOST?.trim() || null;
  const user = env.SMTP_USER?.trim() || null;
  return {
    configured: !!(host && user && env.SMTP_PASS),
    host,
    port: Number(env.SMTP_PORT ?? 587),
    secure: env.SMTP_SECURE === 'true',
    user,
    from: env.SMTP_FROM?.trim() || env.SMTP_USER?.trim() || 'noreply@backboneindia.com',
    hasPassword: !!env.SMTP_PASS,
  };
}

/** Turn a mail-server error into something an admin can act on. */
export function explainEmailError(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; message?: string };
  const msg = err?.message ?? String(e);
  if (err?.code === 'EAUTH' || err?.responseCode === 535 || /535|Username and Password not accepted|BadCredentials/i.test(msg)) {
    return 'The mail server rejected the username or password. For Google Workspace, SMTP_PASS must be a 16-letter App Password (not your normal password), and SMTP_USER must be the full email address.';
  }
  if (err?.code === 'ESOCKET' || err?.code === 'ECONNECTION' || err?.code === 'ETIMEDOUT' || /ECONNREFUSED|ETIMEDOUT|wrong version number/i.test(msg)) {
    return 'Could not reach the mail server. Check SMTP_HOST and SMTP_PORT, and that SMTP_SECURE is "true" for port 465 and "false" for 587.';
  }
  if (/sender address|not owned by user|Invalid From|553/i.test(msg)) {
    return 'The "from" address is not allowed for this account. Set SMTP_FROM to the same address as SMTP_USER, or an alias added under Gmail "Send mail as".';
  }
  return `The mail server said: ${msg.slice(0, 200)}`;
}
