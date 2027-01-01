import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { privatePagesFor } from '@/lib/marketDashboard';

/** The private brand dashboards the signed-in person may open (for their menu). Empty for everyone else. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  return NextResponse.json({ data: user.viewingAs ? [] : privatePagesFor(user.id).map(({ label, href }) => ({ label, href })) });
}
