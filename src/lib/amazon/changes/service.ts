import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createAuditLog } from '@/lib/audit';
import type { AuthenticatedUser } from '@/lib/requireAuth';
import { oneAccount, readableAccounts, ReadError, type ReadableAccount } from '../read';
import { readEntities, sendItems } from './amazon';
import {
  changeSchema, describe, entityKey, needs, planChange, PREVIEW_MINUTES, stillMatches, UNDO_DAYS, type ChangeType, type PlanItem,
} from './rules';

// Preview -> apply -> undo. Anyone who may see an account's client can preview (so Claude can propose); only the
// client's Amazon approvers can apply or undo. Every rule is checked again at apply time, against Amazon's live values.

type User = Pick<AuthenticatedUser, 'id' | 'role' | 'department'>;

export const SETTINGS_ID = 'default';

/** Why Desk may not change Amazon right now, or null. */
export async function changesBlocked(env: Record<string, string | undefined> = process.env): Promise<string | null> {
  if (env.AMAZON_ADS_CHANGES?.trim().toLowerCase() === 'off') return 'Amazon changes are switched off on the server (AMAZON_ADS_CHANGES=off).';
  const s = await prisma.amazonAdsSettings.findUnique({ where: { id: SETTINGS_ID } });
  if (s?.changesPaused) return `Amazon changes are paused by an admin${s.pauseReason ? `: ${s.pauseReason}` : ''}.`;
  return null;
}

export async function isApprover(userId: string, clientId: string | null): Promise<boolean> {
  if (!clientId) return false;
  return !!(await prisma.amazonApprover.findUnique({ where: { clientId_userId: { clientId, userId } }, select: { id: true } }));
}

function accountProblems(a: ReadableAccount): string[] {
  const p: string[] = [];
  if (!a.clientId) p.push('This account is not linked to a client.');
  if (!a.changesEnabled) p.push('Changes are not switched on for this account (an admin turns them on per account).');
  if (a.canWrite === false) p.push('Amazon gives Desk read-only (Viewer) access to this account, so changes would be refused.');
  return p;
}

const asItems = (v: unknown) => v as unknown as PlanItem[];
const json = (v: unknown) => v as unknown as Prisma.InputJsonValue;

function view(c: { id: string; type: string; status: string; summary: string; items: unknown; reason: string | null; expiresAt: Date; createdAt: Date; appliedAt: Date | null; undoneAt: Date | null; error: string | null; accountId: string }) {
  return {
    changeId: c.id, accountId: c.accountId, type: c.type, status: c.status, summary: c.summary, reason: c.reason,
    items: asItems(c.items).map((i) => ({ label: i.label, adType: i.adType, entity: i.entity, id: i.id, field: i.field, before: i.before, after: i.after, result: i.result, undo: i.undo })),
    expiresAt: c.status === 'PREVIEW' ? c.expiresAt : undefined, createdAt: c.createdAt, appliedAt: c.appliedAt, undoneAt: c.undoneAt, error: c.error,
  };
}

// ── Preview ───────────────────────────────────────────────────────────────────

export async function previewChange(user: User, body: unknown) {
  const b = (body ?? {}) as { accountId?: string; reason?: string; change?: unknown };
  const account = await oneAccount(user, b.accountId ?? null);
  const parsed = changeSchema.safeParse(b.change);
  if (!parsed.success) throw new ReadError(`The change is not valid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`, 400);
  const req = parsed.data;

  const live = await readEntities(account, needs(req));
  const plan = planChange(req, live);
  if (plan.problems.length) throw new ReadError(`Not previewed. ${plan.problems.join(' ')}`, 422);

  const blocked = [await changesBlocked(), ...accountProblems(account)].filter((x): x is string => !!x);
  const approver = await isApprover(user.id, account.clientId);
  const summary = describe(req.type, plan.items, account.currency);
  const saved = await prisma.amazonChangeLog.create({
    data: {
      accountId: account.id, clientId: account.clientId ?? '', type: req.type, reason: b.reason?.slice(0, 500) ?? null,
      items: json(plan.items), summary, createdById: user.id, expiresAt: new Date(Date.now() + PREVIEW_MINUTES * 60_000),
    },
  });
  return {
    ...view(saved), account: { id: account.id, name: account.name, currency: account.currency, clientName: account.client?.name ?? null },
    notes: plan.notes,
    canApply: !blocked.length && approver,
    whyNot: [...blocked, ...(approver ? [] : ['You are not an Amazon approver for this client: an approver must apply it.'])],
    next: `Show the person every item above. Apply only after they say yes, with amazon_apply_change changeId "${saved.id}" within ${PREVIEW_MINUTES} minutes.`,
  };
}

// ── Apply ─────────────────────────────────────────────────────────────────────

async function loadChange(user: User, id: string) {
  const change = await prisma.amazonChangeLog.findUnique({ where: { id } });
  if (!change) throw new ReadError('No change with that id.', 404);
  const account = await oneAccount(user, change.accountId).catch(() => { throw new ReadError('No change with that id that you may see.', 404); });
  return { change, account };
}

export async function applyChange(user: User, id: string) {
  const { change, account } = await loadChange(user, id);
  if (change.status !== 'PREVIEW') throw new ReadError(`This change is ${change.status.toLowerCase()}, not a preview waiting to be applied.`, 409);
  if (change.expiresAt < new Date()) {
    await prisma.amazonChangeLog.update({ where: { id }, data: { status: 'EXPIRED' } });
    throw new ReadError(`The preview is older than ${PREVIEW_MINUTES} minutes: preview it again so the values are fresh.`, 409);
  }
  if (!(await isApprover(user.id, account.clientId))) throw new ReadError('Only an Amazon approver of this client can apply changes.', 403);
  const blocked = [await changesBlocked(), ...accountProblems(account)].filter((x): x is string => !!x);
  if (blocked.length) throw new ReadError(blocked.join(' '), 409);

  // claim it, so a double click cannot send it twice
  const claimed = await prisma.amazonChangeLog.updateMany({ where: { id, status: 'PREVIEW' }, data: { status: 'APPLYING' } });
  if (!claimed.count) throw new ReadError('This change is already being applied.', 409);

  const items = asItems(change.items);
  let sent: Awaited<ReturnType<typeof sendItems>>;
  const toSend: number[] = [];
  try {
  // re-check against Amazon: an item someone changed since the preview is skipped, never overwritten
  const live = await readEntities(account, items.filter((i) => i.field !== 'create').map((i) => ({ adType: i.adType, entity: i.entity as 'campaign', id: i.id! })));
  items.forEach((i, idx) => {
    if (i.field !== 'create' && !stillMatches(i, live.get(entityKey(i.adType, i.entity, i.id!)), 'before')) {
      i.result = { ok: false, skipped: true, error: 'Changed on Amazon since the preview; left alone.' };
    } else toSend.push(idx);
  });
  sent = toSend.length ? await sendItems(account, toSend.map((i) => items[i]), 'apply') : { results: [], denied: false };
  } catch (e) {
    // nothing reached Amazon (reading or signing in failed): the preview can be applied again
    await prisma.amazonChangeLog.update({ where: { id }, data: { status: 'PREVIEW' } });
    throw e;
  }
  const { results, denied } = sent;
  results.forEach((r, k) => {
    const item = items[toSend[k]];
    item.result = { ok: r.ok, error: r.error, id: r.id };
    if (r.ok && item.field === 'create' && r.id) item.id = r.id;
  });
  const okCount = items.filter((i) => i.result?.ok).length;
  const status = okCount === items.length ? 'APPLIED' : okCount ? 'PARTIAL' : 'FAILED';
  const saved = await prisma.amazonChangeLog.update({
    where: { id },
    data: { status, items: json(items), appliedById: user.id, appliedAt: new Date(), error: okCount ? null : items.find((i) => i.result?.error)?.result?.error ?? null },
  });
  if (denied) await prisma.amazonAdAccount.update({ where: { id: account.id }, data: { canWrite: false, writeCheckedAt: new Date() } });
  await createAuditLog(user.id, 'AMAZON_CHANGE_APPLIED', id, 'AmazonChangeLog', { status: { before: 'PREVIEW', after: status } });
  return { ...view(saved), applied: okCount, of: items.length, note: denied ? 'Amazon refused with 401/403: this account is read-only (Viewer access). Marked as read-only.' : undefined };
}

// ── Undo ──────────────────────────────────────────────────────────────────────

export async function undoChange(user: User, id: string) {
  const { change, account } = await loadChange(user, id);
  if (!['APPLIED', 'PARTIAL'].includes(change.status)) throw new ReadError(`Only applied changes can be undone (this one is ${change.status.toLowerCase()}).`, 409);
  if (!change.appliedAt || change.appliedAt < new Date(Date.now() - UNDO_DAYS * 86_400_000)) throw new ReadError(`Changes can be undone for ${UNDO_DAYS} days.`, 409);
  if (!(await isApprover(user.id, account.clientId))) throw new ReadError('Only an Amazon approver of this client can undo changes.', 403);
  // an admin pause still allows undo (it only puts back what Desk changed); the server switch stops everything
  if (process.env.AMAZON_ADS_CHANGES?.trim().toLowerCase() === 'off') throw new ReadError('Amazon changes are switched off on the server (AMAZON_ADS_CHANGES=off).', 409);

  const claimed = await prisma.amazonChangeLog.updateMany({ where: { id, status: change.status }, data: { status: 'UNDOING' } });
  if (!claimed.count) throw new ReadError('This change is already being undone.', 409);

  const items = asItems(change.items);
  let sent: Awaited<ReturnType<typeof sendItems>>;
  const toSend: number[] = [];
  const done = items.map((i, idx) => ({ i, idx })).filter(({ i }) => i.result?.ok);
  try {
    const live = await readEntities(account, done.filter(({ i }) => i.field !== 'create').map(({ i }) => ({ adType: i.adType, entity: i.entity as 'campaign', id: i.id! })));
    for (const { i, idx } of done) {
      if (i.field !== 'create' && !stillMatches(i, live.get(entityKey(i.adType, i.entity, i.id!)), 'after')) {
        i.undo = { ok: false, skipped: true, error: 'Changed again on Amazon since; left alone.' };
      } else toSend.push(idx);
    }
    sent = toSend.length ? await sendItems(account, toSend.map((k) => items[k]), 'undo') : { results: [], denied: false };
  } catch (e) {
    await prisma.amazonChangeLog.update({ where: { id }, data: { status: change.status } });
    throw e;
  }
  const { results } = sent;
  results.forEach((r, k) => { items[toSend[k]].undo = { ok: r.ok, error: r.error }; });
  const undone = items.filter((i) => i.undo?.ok).length;
  const status = undone === done.length ? 'UNDONE' : 'UNDO_PARTIAL';
  const saved = await prisma.amazonChangeLog.update({ where: { id }, data: { status, items: json(items), undoneById: user.id, undoneAt: new Date() } });
  await createAuditLog(user.id, 'AMAZON_CHANGE_UNDONE', id, 'AmazonChangeLog', { status: { before: change.status, after: status } });
  return { ...view(saved), undone, of: done.length };
}

// ── Log ───────────────────────────────────────────────────────────────────────

export async function listChanges(user: User, f: { accountId?: string | null; clientId?: string | null; status?: string | null; limit?: number }) {
  const accounts = await readableAccounts(user, { accountId: f.accountId, clientId: f.clientId });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const rows = await prisma.amazonChangeLog.findMany({
    where: { accountId: { in: [...byId.keys()] }, ...(f.status ? { status: f.status.toUpperCase() } : { status: { not: 'EXPIRED' } }) },
    orderBy: { createdAt: 'desc' }, take: Math.min(f.limit ?? 30, 100),
  });
  return rows.map((r) => ({ ...view(r), accountName: byId.get(r.accountId)?.name, currency: byId.get(r.accountId)?.currency }));
}

export type { ChangeType };
