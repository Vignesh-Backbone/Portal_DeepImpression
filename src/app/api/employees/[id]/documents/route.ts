import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { DOC_BUCKET, SIGNED_LINK_SECONDS, docPath, privateRef } from '@/lib/employeeDocs';
import { contentMatchesType, safeFileName } from '@/lib/fileSafety';

const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  // Only self or ADMIN can view documents
  if (user.id !== params.id && user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const docs = await prisma.document.findMany({
      where:   { userId: params.id },
      orderBy: { createdAt: 'desc' },
    });
    // A fresh link that works for a few minutes. The permanent address is never sent to the browser.
    const { getSupabaseAdmin } = await import('@/lib/supabase');
    const storage = getSupabaseAdmin().storage.from(DOC_BUCKET);
    const data = await Promise.all(docs.map(async (d) => {
      const path = docPath(d.url);
      if (!path) return { ...d, url: '' };
      const { data: signed } = await storage.createSignedUrl(path, SIGNED_LINK_SECONDS);
      return { ...d, url: signed?.signedUrl ?? '' };
    }));
    return NextResponse.json({ data });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  if (user.id !== params.id && user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const formData = await req.formData();
    const file     = formData.get('file') as File | null;

    if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    if (!ALLOWED_MIME.includes(file.type)) {
      return NextResponse.json({ error: 'File type not allowed. Use PDF, JPG, PNG, or DOC.' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'File too large. Maximum size is 5MB.' }, { status: 400 });
    }

    // Upload to Supabase Storage (server-side with service role key)
    const { getSupabaseAdmin } = await import('@/lib/supabase');
    const supabase = getSupabaseAdmin();
    const path     = `documents/${params.id}/${Date.now()}-${safeFileName(file.name)}`;
    const buffer   = Buffer.from(await file.arrayBuffer());
    if (!contentMatchesType(buffer, file.type)) {
      return NextResponse.json({ error: 'This file does not look like what it claims to be.' }, { status: 400 });
    }

    const { error: uploadError } = await supabase.storage
      .from(DOC_BUCKET)
      .upload(path, buffer, { contentType: file.type, upsert: false });

    if (uploadError) {
      return NextResponse.json({ error: 'Upload failed: ' + uploadError.message }, { status: 500 });
    }


    const doc = await prisma.document.create({
      data: {
        userId:     params.id,
        name:       file.name,
        url:        privateRef(path),
        mimeType:   file.type,
        sizeBytes:  file.size,
        uploadedBy: user.id,
      },
    });

    return NextResponse.json({ data: doc }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
