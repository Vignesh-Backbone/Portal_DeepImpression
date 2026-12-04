import { prisma } from '@/lib/prisma';

// ── humanId generator ─────────────────────────────────────────────────────────
// A document count (the old approach) silently collides whenever a row is
// deleted or ends up with a malformed projectId (this happened once — the
// count no longer matches the highest number actually in use). Reading a max
// and writing max+1 as two separate steps has the same problem under real
// concurrency: two requests can both read the same max before either writes.
// An atomic $inc on a per-prefix Counter document is the only version of
// this that is actually race-free.

async function nextCounterSeq(key: string): Promise<number> {
  // Ensure the counter document exists — safe to race, at most one of many
  // concurrent first-callers "wins"; the rest just no-op update it.
  await prisma.counter.upsert({
    where:  { id: key },
    update: {},
    create: { id: key, seq: 0 },
  }).catch(() => {});
  const updated = await prisma.counter.update({
    where: { id: key },
    data:  { seq: { increment: 1 } },
  });
  return updated.seq;
}

export async function generateHumanId(projectId?: string | null): Promise<string> {
  if (!projectId) {
    return `TASK-${String(await nextCounterSeq('TASK')).padStart(3, '0')}`;
  }
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  const prefix  = project?.prefix ?? 'TASK';
  return `${prefix}-${String(await nextCounterSeq(prefix)).padStart(3, '0')}`;
}

