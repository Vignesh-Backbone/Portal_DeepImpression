import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { sendEmail, FROM_HEADER } from '@/lib/mailer';
import { istDayKey } from '@/lib/recurringSchedule';
import { daysUntil, needsReminder, type SubLike } from '@/lib/finance/subscriptions';
import { leadNeedsReminder } from '@/lib/finance/funnel';
import { FINANCE_OWNER, hasModule, type FinanceModule } from '@/lib/finance/scope';
import { Prisma } from '@prisma/client';
import { wantsEmailKind } from '@/lib/notifyPrefs';
import { generateHumanId } from '@/lib/taskIds';
import { createTaskHistory } from '@/lib/taskHistory';

const INTERNAL_CLIENT = 'cmxeojta60001v90ytg3bicol'; // Backbone Internal

/**
 * Daily reminders for subscription renewals and sales follow-ups. They go to the person the record belongs to when an
 * admin gave them access, otherwise to the admins, as a bell notification (which also goes to Slack when it is connected) and an email.
 * Amounts and deal values are left out on purpose: a notification can be read without the password.
 * Each date is claimed in the database before anything is sent, so one renewal or follow-up is never announced twice.
 */
/** The active admins: they look after the sales funnel. */
const financeAdmins = () => prisma.user.findMany({ where: { role: 'ADMIN', isActive: true, deletedAt: { isSet: false } }, select: { id: true, name: true, email: true } });
/** Everyone who can open Finance: the owner and the people he named (scope.ts). Renewal reminders go to them, not to every admin. */
const financePeople = () => prisma.user.findMany({ where: { isActive: true, deletedAt: { isSet: false }, OR: [{ email: FINANCE_OWNER }, { moduleAccess: { has: 'finance' } }] }, select: { id: true, name: true, email: true } });

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const nice = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function emailHtml(title: string, line: string, link: string) {
  return `<!DOCTYPE html><html><body style="font-family: Inter, Arial, sans-serif; background:#f8fafc; margin:0; padding:32px;">
  <div style="max-width:520px; margin:0 auto; background:#fff; border-radius:12px; border:1px solid #e2e8f0; overflow:hidden;">
    <div style="background:#2B246D; padding:24px 32px;"><p style="color:#fff; font-size:18px; font-weight:600; margin:0;">Backbone</p></div>
    <div style="padding:32px;">
      <p style="font-size:16px; font-weight:600; color:#0f172a; margin:0 0 8px;">${esc(title)}</p>
      <p style="font-size:14px; color:#475569; margin:0 0 24px;">${esc(line)}</p>
      <a href="${link}" style="display:inline-block; background:#2B246D; color:#fff; text-decoration:none; padding:10px 24px; border-radius:8px; font-size:14px; font-weight:500;">Open</a>
      <p style="font-size:13px; color:#94a3b8; margin:24px 0 0;">You need your password to open it. This is an automated message from Backbone.</p>
    </div></div></body></html>`;
}

/** Records made by someone an admin gave access to are reminded to that person; everything else goes to the admins. */
async function whoToTell(creatorId: string | null | undefined, module: FinanceModule, admins: { id: string; email: string }[]) {
  if (creatorId) {
    const u = await prisma.user.findUnique({ where: { id: creatorId }, select: { id: true, email: true, role: true, isActive: true, moduleAccess: true } });
    if (u?.isActive && u.role !== 'ADMIN' && hasModule(u, module)) return [{ id: u.id, email: u.email }];
  }
  return admins;
}

/** What to put on the board when a person has turned renewal and follow-up emails off. */
interface BoardItem { title: string; description: string; dueKey: string }

/** A task for one person, made once per reminder (the reminder date is already claimed before this runs). */
async function boardTask(userId: string, item: BoardItem): Promise<void> {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const task = await prisma.task.create({
        data: {
          humanId: await generateHumanId(null), title: item.title.slice(0, 200), description: item.description,
          status: 'TO_DO', priority: 'P1', clientId: INTERNAL_CLIENT, assigneeId: userId, reporterId: userId,
          dueDate: new Date(`${item.dueKey}T00:00:00.000Z`), estimatedMinutes: 15, itemType: 'TASK', isPrivate: true,
        },
        select: { id: true },
      });
      await createTaskHistory({ taskId: task.id, actorId: userId, action: 'TASK_CREATED', metadata: { title: item.title, itemType: 'TASK', source: 'FINANCE_REMINDER' } }, prisma);
      return;
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') || attempt === 5) {
        console.error('finance reminder task failed', (e as Error).message);
        return;
      }
    }
  }
}

/**
 * The bell for everyone, then an email, unless the person turned "Renewals and follow-ups" emails off
 * (Settings → Notifications): then the reminder goes on their task board as a private task instead.
 */
async function tell(userIds: { id: string; email: string }[], title: string, line: string, path: string, item: BoardItem) {
  const base = (process.env.NEXTAUTH_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  for (const u of userIds) {
    await createNotification(u.id, 'SYSTEM', title, line, path, { email: false }); // its own email follows
    const prefs = await prisma.user.findUnique({ where: { id: u.id }, select: { notifyPrefs: true } });
    if (!wantsEmailKind(prefs?.notifyPrefs, 'reminders')) {
      await boardTask(u.id, item);
      continue;
    }
    await sendEmail({ from: FROM_HEADER, to: u.email, subject: title, html: emailHtml(title, line, `${base}${path}`) })
      .catch((e) => console.error('finance reminder email failed', (e as Error).message));
  }
}

export interface ReminderResult { subscriptions: number; followUps: number }

export async function runFinanceReminders(now: Date = new Date()): Promise<ReminderResult> {
  const today = istDayKey(now);
  const [admins, books] = await Promise.all([financeAdmins(), financePeople()]);
  if (!admins.length && !books.length) return { subscriptions: 0, followUps: 0 };
  let subscriptions = 0, followUps = 0;

  const subs = await prisma.subscription.findMany({ where: { status: 'ACTIVE' } });
  for (const s of subs) {
    const like: SubLike = { id: s.id, name: s.name, amount: s.amount, cycle: s.cycle, nextRenewal: s.nextRenewal, status: s.status, remindDaysBefore: s.remindDaysBefore, remindedFor: s.remindedFor };
    if (!needsReminder(like, today)) continue;
    const claimed = await prisma.subscription.updateMany({
      where: { id: s.id, OR: [{ remindedFor: null }, { remindedFor: { isSet: false } }, { remindedFor: { not: s.nextRenewal } }] },
      data:  { remindedFor: s.nextRenewal },
    });
    if (claimed.count !== 1) continue;
    const d = daysUntil(today, s.nextRenewal);
    const when = d < 0 ? `was due on ${nice(s.nextRenewal)} (${-d} day${d === -1 ? '' : 's'} ago)` : d === 0 ? 'is due today' : `is due in ${d} day${d === 1 ? '' : 's'} (${nice(s.nextRenewal)})`;
    await tell(books, `Subscription: ${s.name}`, `${s.name} ${when}.${s.autoRenew ? ' It renews automatically.' : ' It does not renew by itself.'}`, '/finance?tab=subscriptions',
      { title: `${s.autoRenew ? 'Check renewal' : 'Renew'}: ${s.name}`, description: `${s.name} ${when}.${s.autoRenew ? ' It renews automatically: check the payment goes through.' : ' It does not renew by itself.'}\n\nOpen Finance → Subscriptions for the details. Made by Desk from the renewal reminder.`, dueKey: s.nextRenewal });
    subscriptions++;
  }

  const leads = await prisma.lead.findMany({ where: { stage: { notIn: ['WON', 'LOST'] }, nextFollowUp: { not: null } } });
  for (const l of leads) {
    if (!leadNeedsReminder(l, today)) continue;
    const claimed = await prisma.lead.updateMany({
      where: { id: l.id, OR: [{ followUpRemindedFor: null }, { followUpRemindedFor: { isSet: false } }, { followUpRemindedFor: { not: l.nextFollowUp as string } }] },
      data:  { followUpRemindedFor: l.nextFollowUp },
    });
    if (claimed.count !== 1) continue;
    // the lead's owner: an admin looking after it, or a person an admin gave access to
    const ownerId = l.ownerId ?? l.createdById;
    const adminOwner = admins.find((x) => x.id === ownerId);
    const who = adminOwner ? [adminOwner] : await whoToTell(ownerId, 'sales', admins);
    const late = (l.nextFollowUp as string) < today ? ` (planned for ${nice(l.nextFollowUp as string)})` : '';
    await tell(who, `Follow up: ${l.name}`, `Time to follow up with ${l.name}${l.company ? ` from ${l.company}` : ''}${late}.`, '/sales',
      { title: `Follow up with ${l.name}${l.company ? ` (${l.company})` : ''}`, description: `Time to follow up with ${l.name}${l.company ? ` from ${l.company}` : ''}${late}.\n\nOpen Sales for the deal. Made by Desk from the follow-up reminder.`, dueKey: (l.nextFollowUp as string) < today ? today : (l.nextFollowUp as string) });
    followUps++;
  }
  return { subscriptions, followUps };
}
