import { NextResponse } from 'next/server';

// The small page a brand sees after (or instead of) authorising on Amazon. It is the whole response of a public API
// route, so it carries its own styles and nothing from Desk. Referrer-Policy: no-referrer is Amazon's requirement.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export function resultPage(ok: boolean, title: string, message: string, status = 200): NextResponse {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>${esc(title)} · Backbone</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f4f5;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#18181b}main{max-width:26rem;margin:1.5rem;padding:2rem;background:#fff;border-radius:1rem;box-shadow:0 1px 3px rgba(0,0,0,.08);text-align:center}.dot{width:3rem;height:3rem;border-radius:999px;margin:0 auto 1rem;display:grid;place-items:center;font-size:1.5rem;color:#fff;background:${ok ? '#10b981' : '#f59e0b'}}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:0;color:#52525b;line-height:1.5}small{display:block;margin-top:1.5rem;color:#a1a1aa}</style></head>
<body><main><div class="dot">${ok ? '✓' : '!'}</div><h1>${esc(title)}</h1><p>${esc(message)}</p><small>Backbone</small></main></body></html>`;
  return new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' } });
}
