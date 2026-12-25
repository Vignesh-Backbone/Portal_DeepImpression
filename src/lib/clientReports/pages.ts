import { PRIVATE_HEADERS } from './rules';

// The few plain pages a brand sees around its report: the password box and "not available". No Desk code runs on them.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const shell = (title: string, inner: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow, noarchive"><title>${esc(title)}</title>
<style>body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;background:#f6f5fb;color:#1f2937;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:1rem;box-sizing:border-box}
main{background:#fff;border-radius:16px;box-shadow:0 10px 40px rgba(43,36,109,.12);padding:2rem;max-width:24rem;width:100%;box-sizing:border-box}
h1{font-size:1.25rem;margin:0 0 .5rem;color:#2B246D}p{margin:.5rem 0;color:#4b5563}label{display:block;font-size:.875rem;margin:1rem 0 .35rem;color:#374151}
input{width:100%;box-sizing:border-box;font:inherit;padding:.7rem .8rem;border:1px solid #d1d5db;border-radius:10px}input:focus{outline:2px solid #2B246D;outline-offset:1px}
button{margin-top:1rem;width:100%;font:inherit;font-weight:600;padding:.75rem;border:0;border-radius:10px;background:#2B246D;color:#fff;cursor:pointer}.err{color:#b91c1c;font-size:.9rem}small{display:block;margin-top:1.25rem;color:#9ca3af}</style></head><body><main>${inner}<small>Shared privately by Backbone</small></main></body></html>`;

const page = (html: string, status: number, extra: Record<string, string> = {}) => new Response(html, {
  status, headers: { ...PRIVATE_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", ...extra },
});

/** One answer for every link that does not work (wrong, turned off, expired, archived, nothing published): it gives nothing away. */
export const unavailable = (status = 404) => page(shell('Report not available', '<h1>This report is not available</h1><p>The link may have been turned off or replaced, or it has expired. Please ask your Backbone contact for the current link.</p>'), status);

export const expiredFile = () => page(shell('Link expired', '<h1>This download link has expired</h1><p>Open your report link again and press the download button once more.</p>'), 410);

export const passwordForm = (action: string, message: string | null, status: number) => page(shell('Private report',
  `<h1>Private report</h1><p>Enter the password you were given to open it.</p>${message ? `<p class="err" role="alert">${esc(message)}</p>` : ''}
<form method="post" action="${esc(action)}"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" autofocus required maxlength="100"><button type="submit">Open report</button></form>`), status);
