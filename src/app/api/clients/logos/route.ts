import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';

/** GET: every client's name and logo, for showing brand logos next to brand names (My Brands, Command Centre). Staff only. */
export async function GET() {
  const { error } = await requireAuth();
  if (error) return error;
  const clients = await prisma.client.findMany({ where: { logoUrl: { not: null } }, select: { id: true, name: true, logoUrl: true } });
  return NextResponse.json({ data: clients }, { headers: { 'Cache-Control': 'private, max-age=300' } });
}
