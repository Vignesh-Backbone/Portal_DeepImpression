import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { DOC_BUCKET, docPath } from '@/lib/employeeDocs';

export async function DELETE(
  _req: NextRequest,
  props: { params: Promise<{ id: string; docId: string }> }
) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  try {
    const doc = await prisma.document.findUnique({ where: { id: params.docId } });
    if (!doc) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    // Only the document owner or ADMIN can delete
    if (doc.userId !== user.id && user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Remove the stored file as well, not just the database entry
    const path = docPath(doc.url);
    if (path) {
      const { getSupabaseAdmin } = await import('@/lib/supabase');
      await getSupabaseAdmin().storage.from(DOC_BUCKET).remove([path]).catch(() => {});
    }
    await prisma.document.delete({ where: { id: params.docId } });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
