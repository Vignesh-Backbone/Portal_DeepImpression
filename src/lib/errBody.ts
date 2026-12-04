/**
 * Reads the error message out of a failed fetch response. A server that crashed or timed out can answer with an
 * empty or non-JSON body; calling res.json() on that throws "Unexpected end of JSON input", which hid the real
 * problem from people. This always returns a readable message instead.
 */
export async function errBody(res: Response): Promise<{ error: string }> {
  const fallback = res.status >= 500
    ? 'The server had a problem. Please try again in a moment.'
    : res.status === 401 ? 'Your session has ended. Please sign in again.'
    : `The request failed (${res.status}). Please try again.`;
  try {
    const text = await res.text();
    if (!text) return { error: fallback };
    const j = JSON.parse(text) as { error?: unknown };
    return { error: typeof j.error === 'string' && j.error ? j.error : fallback };
  } catch {
    return { error: fallback };
  }
}
