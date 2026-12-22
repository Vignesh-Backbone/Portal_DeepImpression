import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { createAuditLog } from '@/lib/audit';
import { WASEEM } from '@/lib/flipkartPo/rules';
import { bad, poSettings, requirePos } from '@/lib/flipkartPo/server';

const schema = z.object({ contacts: z.array(z.string().trim().toLowerCase().email('One of the email addresses is not right.')).max(10), autoEscalate: z.boolean() });

/** Whom an overdue payment is escalated to. Admins and Waseem: it decides who outside the company gets mail from Desk. */
export async function PUT(req: NextRequest) {
  const { user, error } = await requirePos(true);
  if (error) return error;
  if (user.role !== 'ADMIN' && user.id !== WASEEM) return bad('Only an admin or Waseem can change the contacts.', 403);
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return bad(p.error.issues[0]?.message ?? 'Check the form.');
  const d = { contacts: [...new Set(p.data.contacts)], autoEscalate: p.data.autoEscalate && p.data.contacts.length > 0, updatedByName: user.name };
  const before = await poSettings();
  const data = await prisma.flipkartPoSettings.upsert({ where: { id: 'singleton' }, update: d, create: { id: 'singleton', ...d } });
  await createAuditLog(user.id, 'FLIPKART_PO_CONTACTS', 'singleton', 'FlipkartPoSettings', { contacts: { before: before.contacts.join(', '), after: d.contacts.join(', ') }, autoEscalate: { before: before.autoEscalate, after: d.autoEscalate } });
  return NextResponse.json({ data });
}
