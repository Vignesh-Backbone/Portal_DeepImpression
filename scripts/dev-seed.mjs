// Fills the DEVELOPMENT database with a few made-up people so the portal can be tried locally.
//
//   node scripts/dev-seed.mjs
//
// It REFUSES to run unless the database name ends in "_dev", so it can never touch live data.
// The passwords are random and printed once here. They only work on the development database.

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';

const url = process.env.DATABASE_URL ?? '';
const dbName = (() => { try { return new URL(url).pathname.slice(1); } catch { return ''; } })();
if (!dbName.endsWith('_dev')) {
  console.error(`Refusing to seed "${dbName || 'unknown'}": the database name must end in _dev.`);
  process.exit(1);
}

const prisma = new PrismaClient();
const people = [
  { email: 'dev-admin@example.test',  name: 'Dev Admin',  role: 'ADMIN',    designation: 'Founder' },
  { email: 'dev-admin2@example.test', name: 'Dev Admin Two', role: 'ADMIN', designation: 'Co-Founder' },
  { email: 'dev-asha@example.test',   name: 'Asha Dev',   role: 'EMPLOYEE', designation: 'Designer' },
  { email: 'dev-ravi@example.test',   name: 'Ravi Dev',   role: 'EMPLOYEE', designation: 'Developer' },
  { email: 'dev-mei@example.test',    name: 'Mei Dev',    role: 'EMPLOYEE', designation: 'Marketer' },
];

for (const p of people) {
  const existing = await prisma.user.findUnique({ where: { email: p.email } });
  if (existing) { console.log(`exists   ${p.email}`); continue; }
  const password = randomBytes(9).toString('base64url');
  const hash = await bcrypt.hash(password, 10);
  await prisma.user.create({ data: { email: p.email, name: p.name, role: p.role, designation: p.designation, department: 'Dev', passwordHash: hash, hashedPassword: hash, isActive: true, joiningDate: new Date('2025-01-15T12:00:00Z') } });
  console.log(`created  ${p.email}   password: ${password}`);
}
if (!(await prisma.client.findFirst({ where: { name: 'Dev Brand' } }))) await prisma.client.create({ data: { name: 'Dev Brand' } });
await prisma.companySettings.upsert({ where: { id: 'singleton' }, update: {}, create: { id: 'singleton', name: 'Deep Impression (dev)' } });
console.log('Development database ready:', dbName);
await prisma.$disconnect();
