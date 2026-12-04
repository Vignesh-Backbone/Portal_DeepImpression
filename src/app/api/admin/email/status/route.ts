import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { emailSetup } from '@/lib/emailStatus';

/** Admin only: how email sending is set up (server, account, from-address — never the password). */
export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;
  return NextResponse.json({ data: emailSetup() });
}
