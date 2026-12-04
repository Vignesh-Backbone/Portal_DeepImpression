// HR documents (ID scans, certificates...) are kept in a PRIVATE storage bucket. The database remembers
// only where each file is ("private:<path>"). A short-lived signed link is created each time someone
// who is allowed to open the document asks for it, so a copied link stops working within minutes.

export const DOC_BUCKET = 'employee-docs';
export const SIGNED_LINK_SECONDS = 900;

export const privateRef = (path: string) => `private:${path}`;

/** The storage path behind a stored reference (also understands old public links). */
export function docPath(stored: string): string | null {
  if (stored.startsWith('private:')) return stored.slice('private:'.length);
  const m = stored.match(/\/storage\/v1\/object\/(?:public|sign)\/employee-docs\/([^?]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}
