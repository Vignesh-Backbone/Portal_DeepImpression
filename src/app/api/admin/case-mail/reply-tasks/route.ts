import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { loadCaseMail } from '@/lib/google/gmail';
import { tidyReplyTasks } from '@/lib/taskMailSync';

export const maxDuration = 60;

/**
 * POST /api/admin/case-mail/reply-tasks: tidies the open "Reply:" tasks made from brand mails: Done where the team
 * already answered in the thread, else given to the team member the brand's last mail is addressed to. Admins only;
 * safe to run again.
 */
export async function POST() {
  const { error } = await requireAdmin();
  if (error) return error;
  if (!(await loadCaseMail()).refreshToken) return NextResponse.json({ error: 'The info@ mailbox is not connected.' }, { status: 409 });
  try { return NextResponse.json({ data: await tidyReplyTasks(50_000) }); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
}
