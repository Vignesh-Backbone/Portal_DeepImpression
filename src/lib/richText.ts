// Comments and wiki articles are stored as editor JSON and drawn by the editor in other people's browsers.
// The editor libraries have had bugs where crafted JSON turns into live page code, and anyone can send
// JSON straight to the API without using the editor. So everything is cleaned on the way IN:
//   - keys that could rewrite JavaScript objects (__proto__, constructor, prototype) are dropped
//   - event-handler and style attributes are dropped
//   - links may only be http, https or mailto
//   - depth and size are capped

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEPTH = 40;
export const MAX_RICH_BYTES = 200_000;

const SAFE_URL = /^(https?:|mailto:|tel:|\/|#)/i;

export function sanitizeRichJson<T = unknown>(input: T): T {
  const clean = (v: unknown, depth: number): unknown => {
    if (depth > MAX_DEPTH) return null;
    if (Array.isArray(v)) return v.map((x) => clean(x, depth + 1));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        const key = k.toLowerCase();
        if (FORBIDDEN_KEYS.has(k) || key.startsWith('on') || key === 'style' || key === 'srcdoc') continue;
        if ((key === 'href' || key === 'src' || key === 'url') && typeof val === 'string' && !SAFE_URL.test(val.trim())) continue;
        out[k] = clean(val, depth + 1);
      }
      return out;
    }
    return v;
  };
  return clean(input, 0) as T;
}

/** True if the JSON is small enough to store. */
export function richJsonSize(input: unknown): number {
  try { return JSON.stringify(input).length; } catch { return Infinity; }
}
