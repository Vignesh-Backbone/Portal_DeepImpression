import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { z } from 'zod';
import { ensureClientFolder } from '@/lib/clientDrive';
import { driveSetup } from '@/lib/google/drive';

const createClientSchema = z.object({
  name:          z.string().min(1).max(150),
  industry:      z.string().max(100).optional(),
  website:       z.string().max(300).optional(),
  contactName:   z.string().max(150).optional(),
  contactEmail:  z.string().email().max(200).optional().or(z.literal('')),
  contactPhone:  z.string().max(30).optional(),
  notes:         z.string().max(2000).optional(),
  accountLeadId: z.string().optional(),
  status:        z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

export const maxDuration = 30;

export async function GET() {
  const { error } = await requireAuth();
  if (error) return error;

  try {
    const data = await prisma.client.findMany({
      orderBy: { name: 'asc' },
      include: {
        accountLead: { select: { id: true, name: true, avatarUrl: true } },
        _count:      { select: { projects: true, tasks: true } },
      },
    });
    return NextResponse.json({ data });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;

  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — ADMIN only' }, { status: 403 });
  }

  const body   = await req.json() as unknown;
  const parsed = createClientSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    const created = await prisma.client.create({
      data:    parsed.data,
      include: { accountLead: { select: { id: true, name: true, avatarUrl: true } } },
    });

    // Its own Drive folder, when Drive is connected. Never lets a Drive hiccup stop the client being created:
    // the folder can always be made later from the client's Files tab.
    let data = created;
    try {
      if (await driveSetup()) {
        const folderId = await Promise.race([
          ensureClientFolder(created.name),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 15_000)),
        ]);
        data = await prisma.client.update({ where: { id: created.id }, data: { driveFolderId: folderId }, include: { accountLead: { select: { id: true, name: true, avatarUrl: true } } } });
      }
    } catch (e) {
      console.error('[clients] could not make the Drive folder for a new client', (e as Error).message);
    }
    return NextResponse.json({ data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
