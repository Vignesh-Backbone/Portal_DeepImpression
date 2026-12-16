import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { dueFor } from '@/lib/taskTimelineServer';
import { generateHumanId } from '@/lib/taskIds';
import { createTaskHistory } from '@/lib/taskHistory';
import { createNotification } from '@/lib/notifications';
import { formatEffort } from '@/lib/effortUtils';

/** One task inside a template. dueInDays counts working days (Mon–Sat) from the start date. */
export const templateItemSchema = z.object({
  title:            z.string().trim().min(1, 'Every task needs a title').max(200),
  description:      z.string().trim().max(2000).nullable().optional(),
  team:             z.enum(['MARKETING', 'DESIGN', 'DEV', 'KEY_ACCOUNTS', 'OPS', 'WAREHOUSE', 'ADS']).nullable().optional(),
  priority:         z.enum(['P0', 'P1', 'P2', 'P3']).default('P2'),
  estimatedMinutes: z.number().int().min(5, 'Each estimate must be at least 5 minutes').max(6000),
  dueInDays:        z.number().int().min(0).max(365).nullable().optional(),
  assigneeId:       z.string().nullable().optional(),
});

export const templateSchema = z.object({
  name:        z.string().trim().min(2, 'Give the template a name').max(120),
  description: z.string().trim().max(500).nullable().optional(),
  items:       z.array(templateItemSchema).min(1, 'Add at least one task').max(40),
});

export const applySchema = z.object({
  clientId:   z.string().min(1, 'Choose a client'),
  projectId:  z.string().nullable().optional(),
  startDate:  z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Optional: give every task without its own person to this one. */
  assigneeId: z.string().nullable().optional(),
  /** Added in front of every title, e.g. "[Energyman]". */
  prefix:     z.string().trim().max(60).nullable().optional(),
});

export type TemplateItem = z.infer<typeof templateItemSchema>;
export type TemplateInput = z.infer<typeof templateSchema>;
export type ApplyInput = z.infer<typeof applySchema>;

/** Start date + n working days (Sundays skipped), at noon IST-ish (06:30 UTC) so the date never shifts. */
export function addWorkingDays(start: string, n: number): Date {
  const [y, m, d] = start.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 6, 30));
  let left = n;
  while (left > 0) {
    dt.setUTCDate(dt.getUTCDate() + 1);
    if (dt.getUTCDay() !== 0) left--;
  }
  if (dt.getUTCDay() === 0) dt.setUTCDate(dt.getUTCDate() + 1); // never due on a Sunday
  return dt;
}

/** Creates every task in the template for one client. Returns the new tasks. */
export async function applyTemplate(items: TemplateItem[], input: ApplyInput, actorId: string, templateName: string) {
  const client = await prisma.client.findUnique({ where: { id: input.clientId }, select: { id: true } });
  if (!client) throw new Error('That client no longer exists.');
  if (input.projectId) {
    const p = await prisma.project.findUnique({ where: { id: input.projectId }, select: { clientId: true } });
    if (!p || p.clientId !== input.clientId) throw new Error('That project belongs to another client.');
  }
  const wanted = [...new Set(items.map((i) => i.assigneeId || input.assigneeId).filter((x): x is string => !!x))];
  const active = new Set((await prisma.user.findMany({ where: { id: { in: wanted }, isActive: true }, select: { id: true } })).map((u) => u.id));

  const start = new Date(Math.max(Date.now(), Date.parse(`${input.startDate}T10:00:00+05:30`)));
  const made: { id: string; humanId: string; title: string; assigneeId: string | null }[] = [];
  for (const it of items) {
    const who = it.assigneeId || input.assigneeId || null;
    const assigneeId = who && active.has(who) ? who : null;
    const title = (input.prefix ? `${input.prefix} ${it.title}` : it.title).slice(0, 200);
    let task: (typeof made)[number] | undefined;
    for (let attempt = 1; attempt <= 5 && !task; attempt++) {
      const humanId = await generateHumanId(input.projectId ?? undefined);
      try {
        task = await prisma.task.create({
          data: {
            humanId, title, description: it.description ?? undefined, status: 'TO_DO', priority: it.priority,
            clientId: input.clientId, projectId: input.projectId ?? undefined, team: it.team ?? undefined,
            assigneeId: assigneeId ?? undefined, reporterId: actorId, itemType: 'TASK',
            estimatedMinutes: it.estimatedMinutes,
            dueDate: it.dueInDays != null ? addWorkingDays(input.startDate, it.dueInDays) : await dueFor(title, start),
          },
          select: { id: true, humanId: true, title: true, assigneeId: true },
        });
      } catch (e) {
        const collision = e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && (e.meta?.target as string[] | undefined)?.includes('humanId');
        if (!collision || attempt === 5) throw e;
      }
    }
    if (!task) throw new Error('Could not create a task.');
    await createTaskHistory({ taskId: task.id, actorId, action: 'TASK_CREATED', metadata: { title, itemType: 'TASK', priority: it.priority, estimatedMinutes: it.estimatedMinutes, assigneeId, template: templateName } }, prisma);
    await createTaskHistory({ taskId: task.id, actorId, action: 'ESTIMATED_EFFORT_SET', fieldName: 'estimatedMinutes', newValue: formatEffort(it.estimatedMinutes), newRawValue: String(it.estimatedMinutes) }, prisma);
    made.push(task);
  }

  // One notification per person, not one per task
  const byPerson = new Map<string, number>();
  for (const t of made) if (t.assigneeId && t.assigneeId !== actorId) byPerson.set(t.assigneeId, (byPerson.get(t.assigneeId) ?? 0) + 1);
  await Promise.all([...byPerson].map(([uid, n]) => createNotification(uid, 'TASK_ASSIGNED', `${n} new task${n === 1 ? '' : 's'} for you`, `From the "${templateName}" template.`, '/tasks?mine=1')));
  return made;
}
