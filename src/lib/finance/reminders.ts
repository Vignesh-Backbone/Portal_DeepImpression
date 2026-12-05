import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { sendEmail, FROM_HEADER } from '@/lib/mailer';
import { istDayKey } from '@/lib/recurringSchedule';
import { daysUntil, needsReminder, type SubLike } from '@/lib/finance/subscriptions';
import { leadNeedsReminder } from '@/lib/finance/funnel';
import { hasModule, type FinanceModule } from '@/lib/finance/scope';

/**
 * Daily reminders for subscription renewals and sales follow-ups. They go to the person the record belongs to when an
 * admin gave them access, otherwise to the admins, as a bell notification (which also goes to Slack when it is connected) and an email.
 * Amounts and deal values are left out on purpose: a notification can be read without the password.
 * Each date is claimed in the database before anything is sent, so one renewal or follow-up is never announced twice.
 */
/** Everyone who can open the finance section: the active admins. */
const financeAdmins = () => prisma.user.findMany({ where: { role: 'ADMIN', isActive: true, deletedAt: { isSet: false } }, select: { id: true, name: true, email: true } });

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const nice = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function emailHtml(title: string, line: string, link: string) {
  return `<!DOCTYPE html><html><body style="font-family: Inter, Arial, sans-serif; background:#f8fafc; margin:0; padding:32px;">
  <div style="max-width:520px; margin:0 auto; background:#fff; border-radius:12px; border:1px solid #e2e8f0; overflow:hidden;">
    <div style="background:#2B246D; padding:24px 32px;"><p style="color:#fff; font-size:18px; font-weight:600; margin:0;">Backbone Dungeon</p></div>
    <div style="padding:32px;">
      <p style="font-size:16px; font-weight:600; color:#0f172a; margin:0 0 8px;">${esc(title)}</p>
      <p style="font-size:14px; color:#475569; margin:0 0 24px;">${esc(line)}</p>
      <a href="${link}" style="display:inline-block; background:#2B246D; color:#fff; text-decoration:none; padding:10px 24px; border-radius:8px; font-size:14px; font-weight:500;">Open</a>
      <p style="font-size:13px; color:#94a3b8; margin:24px 0 0;">You need your password to open it. This is an automated message from Backbone Dungeon.</p>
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

async function tell(userIds: { id: string; email: string }[], title: string, line: string, path: string) {
  const base = (process.env.NEXTAUTH_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  for (const u of userIds) {
    await createNotification(u.id, 'SYSTEM', title, line, path, { email: false }); // its own email follows
    await sendEmail({ from: FROM_HEADER, to: u.email, subject: title, html: emailHtml(title, line, `${base}${path}`) })
      .catch((e) => console.error('finance reminder email failed', (e as Error).message));
  }
}

export interface ReminderResult { subscriptions: number; followUps: number }

export async function runFinanceReminders(now: Date = new Date()): Promise<ReminderResult> {
  const today = istDayKey(now);
  const admins = await financeAdmins();
  if (!admins.length) return { subscriptions: 0, followUps: 0 };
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
    await tell(await whoToTell(s.createdById, 'finance', admins), `Subscription: ${s.name}`, `${s.name} ${when}.${s.autoRenew ? ' It renews automatically.' : ' It does not renew by itself.'}`, '/finance?tab=subscriptions');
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
    await tell(who, `Follow up: ${l.name}`, `Time to follow up with ${l.name}${l.company ? ` from ${l.company}` : ''}${late}.`, '/sales');
    followUps++;
  }
  return { subscriptions, followUps };
}
