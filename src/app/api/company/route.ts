import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { loadCompany } from '@/lib/company';

const updateSchema = z.object({
  name:          z.string().min(1).max(100).optional(),
  logoUrl:       z.string().url().optional().nullable(),
  address:       z.string().max(300).optional().nullable(),
  payslipFooter: z.string().max(200).optional().nullable(),
  legalName:     z.string().max(120).optional().nullable(),
  gstin:         z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'That is not a valid GSTIN (15 characters, like 33AXGPV9637F2Z0)').or(z.literal('')).optional().nullable(),
  officeAddress: z.string().max(300).optional().nullable(),
  phone:         z.string().max(30).optional().nullable(),
  website:       z.string().url().max(200).or(z.literal('')).optional().nullable(),
});

/** GET /api/company — any authenticated user */
export async function GET() {
  const { error } = await requireAuth();
  if (error) return error;

  try {
    await loadCompany(); // makes sure the official details (GST certificate, Google listing) are saved
    const settings = await prisma.companySettings.upsert({
      where:  { id: 'singleton' },
      update: {},
      create: { id: 'singleton', name: 'Backbone Dungeon' },
    });
    return NextResponse.json({ data: settings });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** PATCH /api/company — ADMIN only */
export async function PATCH(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body   = await req.json() as unknown;
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    const settings = await prisma.companySettings.upsert({
      where:  { id: 'singleton' },
      update: Object.fromEntries(Object.entries(parsed.data).map(([k, v]) => [k, v === '' ? null : v])),
      create: {
        id:            'singleton',
        name:          parsed.data.name          ?? 'Backbone Dungeon',
        logoUrl:       parsed.data.logoUrl       ?? null,
        address:       parsed.data.address       ?? null,
        payslipFooter: parsed.data.payslipFooter ?? null,
        legalName:     parsed.data.legalName     || null,
        gstin:         parsed.data.gstin         || null,
        officeAddress: parsed.data.officeAddress ?? null,
        phone:         parsed.data.phone         ?? null,
        website:       parsed.data.website       || null,
      },
    });
    return NextResponse.json({ data: settings });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
