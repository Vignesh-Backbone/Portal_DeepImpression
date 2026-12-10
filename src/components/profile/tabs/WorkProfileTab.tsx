'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Copy, Check, Mail, Phone, MapPin, Plus, X, Loader2, ArrowUpRight, Store } from 'lucide-react';
import { format, isValid } from 'date-fns';
import { cn, getInitials } from '@/lib/utils';
import { useMyProfile } from '@/hooks/useMyProfile';
import { MARKETPLACES, WORK_SKILLS, MAX_TAGS, MAX_TAG_LENGTH, cleanTags, tenure } from '@/lib/workProfile';
import { JoiningDateRequest } from '@/components/profile/JoiningDateRequest';
import type { MyProfile, ProfileBrand } from '@/types/profile';

const MUTED = 'text-gray-400 dark:text-violet-300/55';
const CARD  = 'rounded-lg border border-gray-200 bg-gray-50/60 dark:border-white/10 dark:bg-white/5';

function SectionHead({ title, hint, right }: { title: string; hint?: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 pb-3 border-b border-gray-100 dark:border-white/10 mb-4">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{title}</h3>
        {hint && <p className={cn('text-xs mt-0.5', MUTED)}>{hint}</p>}
      </div>
      {right}
    </div>
  );
}

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <p className={cn('text-xs font-medium uppercase tracking-wider mb-1', MUTED)}>{label}</p>
      <div className="text-sm font-medium text-gray-900 dark:text-white">{children}</div>
    </div>
  );
}

const NotSet = ({ text = 'Not set' }: { text?: string }) => <span className={cn('italic font-normal', MUTED)}>{text}</span>;

function CopyId({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => void navigator.clipboard.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })}
      className="group flex items-center gap-1.5 font-mono hover:text-violet-600 dark:hover:text-violet-400 transition-colors duration-150"
    >
      <span>{value.slice(0, 8).toUpperCase()}</span>
      {copied ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3 opacity-0 group-hover:opacity-100 text-gray-300 dark:text-violet-400/35 transition-opacity" />}
    </button>
  );
}

const EMPLOYMENT: Record<string, string> = { FULL_TIME: 'Full time', PART_TIME: 'Part time', CONTRACT: 'Contract' };
const LOCATION:   Record<string, string> = { OFFICE: 'Office', REMOTE: 'Remote', HYBRID: 'Hybrid' };
const HEALTH:     Record<string, { dot: string; label: string }> = {
  GOOD:    { dot: 'bg-emerald-500', label: 'Good' },
  WATCH:   { dot: 'bg-amber-500',   label: 'Watch' },
  AT_RISK: { dot: 'bg-rose-500',    label: 'At risk' },
};

function Person({ p }: { p: { id: string; name: string; avatarUrl: string | null; designation: string | null } }) {
  return (
    <Link href={`/hr/${p.id}`} className={cn('flex items-center gap-2.5 p-2.5 min-w-0 hover:border-violet-300 dark:hover:border-violet-500/50 transition-colors', CARD)}>
      <span className="w-8 h-8 rounded-full overflow-hidden bg-violet-100 dark:bg-violet-900/40 flex items-center justify-center text-xs font-semibold text-violet-700 dark:text-violet-300 shrink-0">
        {p.avatarUrl ? <img src={p.avatarUrl} alt={p.name} className="w-full h-full object-cover" /> : getInitials(p.name)}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-gray-900 dark:text-white truncate">{p.name}</span>
        {p.designation && <span className={cn('block text-xs truncate', MUTED)}>{p.designation}</span>}
      </span>
    </Link>
  );
}

// ── About ─────────────────────────────────────────────────────────────────────

function About({ user }: { user: MyProfile }) {
  // joiningDate is the real start date; createdAt (account made) is only a fallback for older accounts
  const joined   = user.joiningDate ? new Date(user.joiningDate) : user.createdAt ? new Date(user.createdAt) : null;
  const okJoined = joined && isValid(joined) ? joined : null;
  const since    = okJoined ? tenure(okJoined, new Date()) : null;

  return (
    <section>
      <SectionHead title="About" hint="Your role and who you work with. Ask HR or an admin to change role details." />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-5 gap-x-6">
        <Field label="Designation">{user.designation ?? <NotSet />}</Field>
        <Field label="Department">
          {user.department
            ? <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-violet-50 text-violet-700 dark:bg-white/10 dark:text-violet-200">{user.department}</span>
            : <NotSet />}
        </Field>
        <Field label="Joined">
          {okJoined ? (
            <>
              <span>{format(okJoined, 'd MMM yyyy')}</span>
              {since && <span className={cn('ml-2 text-xs font-normal', MUTED)}>{since} with Backbone</span>}
            </>
          ) : <NotSet />}
          <JoiningDateRequest currentDate={user.joiningDate ? new Date(user.joiningDate).toISOString().slice(0, 10) : null} />
        </Field>
        <Field label="Employment">{user.employmentType ? EMPLOYMENT[user.employmentType] ?? user.employmentType : <NotSet />}</Field>
        <Field label="Employee ID"><CopyId value={user.id} /></Field>
        <Field label="Work email">
          <a href={`mailto:${user.email}`} className="inline-flex items-center gap-1.5 min-w-0 hover:text-violet-600 dark:hover:text-violet-300">
            <Mail className={cn('w-3.5 h-3.5 shrink-0', MUTED)} /><span className="truncate">{user.email}</span>
          </a>
        </Field>
        <Field label="Work phone">
          {user.phone
            ? <a href={`tel:${user.phone.replace(/\s+/g, '')}`} className="inline-flex items-center gap-1.5 hover:text-violet-600 dark:hover:text-violet-300"><Phone className={cn('w-3.5 h-3.5', MUTED)} />{user.phone}</a>
            : <NotSet text="Add it in Personal Info" />}
        </Field>
        <Field label="Works from">
          {user.workLocation
            ? <span className="inline-flex items-center gap-1.5"><MapPin className={cn('w-3.5 h-3.5', MUTED)} />{LOCATION[user.workLocation] ?? user.workLocation}</span>
            : <NotSet />}
        </Field>
        <Field label="Reports to">
          {user.manager ? <Person p={user.manager} /> : <NotSet text="Not assigned" />}
        </Field>
        {user.reports.length > 0 && (
          <Field label={`Reports to you (${user.reports.length})`} wide>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {user.reports.map((r) => <Person key={r.id} p={r} />)}
            </div>
          </Field>
        )}
      </div>
    </section>
  );
}

// ── My brands ─────────────────────────────────────────────────────────────────

function BrandTile({ b }: { b: ProfileBrand }) {
  const h = b.health ? HEALTH[b.health] : undefined;
  return (
    <Link
      href={`/clients/${b.id}`}
      className={cn('group flex items-center gap-3 p-3 min-w-0 hover:border-violet-300 dark:hover:border-violet-500/50 transition-colors', CARD, b.status === 'INACTIVE' && 'opacity-60')}
    >
      <span className="w-9 h-9 rounded-md overflow-hidden bg-white dark:bg-white/10 border border-gray-200 dark:border-white/10 flex items-center justify-center text-xs font-semibold text-gray-600 dark:text-violet-200 shrink-0">
        {b.logoUrl ? <img src={b.logoUrl} alt="" className="w-full h-full object-contain" /> : getInitials(b.name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-gray-900 dark:text-white truncate">{b.name}</span>
        <span className={cn('flex items-center gap-1.5 text-xs', MUTED)}>
          {b.status === 'INACTIVE' ? 'Inactive' : h ? <><span className={cn('w-1.5 h-1.5 rounded-full', h.dot)} />{h.label}</> : 'Active'}
        </span>
      </span>
      <ArrowUpRight className={cn('w-4 h-4 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity', MUTED)} />
    </Link>
  );
}

function MyBrands({ brands }: { brands: ProfileBrand[] }) {
  const active = brands.filter((b) => b.status === 'ACTIVE').length;
  return (
    <section>
      <SectionHead
        title="My brands"
        hint={brands.length ? `You are the account lead for ${active} active ${active === 1 ? 'brand' : 'brands'}.` : undefined}
      />
      {brands.length === 0 ? (
        <div className={cn('flex items-center gap-3 p-4 text-sm', CARD, MUTED)}>
          <Store className="w-4 h-4 shrink-0" /> You are not the account lead on any brand yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {brands.map((b) => <BrandTile key={b.id} b={b} />)}
        </div>
      )}
    </section>
  );
}

// ── Work this month ───────────────────────────────────────────────────────────

function Stat({ label, value, tone, href }: { label: string; value: string | number; tone?: string; href?: string }) {
  const body = (
    <>
      <p className={cn('text-2xl font-semibold tabular-nums', tone ?? 'text-gray-900 dark:text-white')}>{value}</p>
      <p className={cn('text-xs mt-0.5', MUTED)}>{label}</p>
    </>
  );
  return href
    ? <Link href={href} className={cn('p-3 text-center hover:border-violet-300 dark:hover:border-violet-500/50 transition-colors', CARD)}>{body}</Link>
    : <div className={cn('p-3 text-center', CARD)}>{body}</div>;
}

function WorkThisMonth({ user }: { user: MyProfile }) {
  const w = user.monthWork;
  const onTimeTone = w.onTimePct === null ? undefined
    : w.onTimePct >= 85 ? 'text-emerald-600 dark:text-emerald-400'
    : w.onTimePct >= 60 ? 'text-amber-600 dark:text-amber-400'
    : 'text-rose-600 dark:text-rose-400';
  return (
    <section>
      <SectionHead
        title={`Work in ${format(new Date(), 'MMMM')}`}
        hint="From the tasks you own. Open and overdue count everything still on your plate."
        right={<Link href="/tasks?mine=1" className="shrink-0 text-xs font-medium text-violet-600 dark:text-violet-300 hover:underline">My tasks</Link>}
      />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Stat label="Done this month" value={w.done} tone="text-emerald-600 dark:text-emerald-400" />
        <Stat label="Open" value={w.open} href="/tasks?mine=1" />
        <Stat label="Overdue" value={w.overdue} tone={w.overdue ? 'text-rose-600 dark:text-rose-400' : undefined} href={w.overdue ? '/tasks?mine=1&due=overdue' : undefined} />
        <Stat label="On time" value={w.onTimePct === null ? '–' : `${w.onTimePct}%`} tone={onTimeTone} />
      </div>
    </section>
  );
}

// ── Skills & platforms ────────────────────────────────────────────────────────

function TagPicker({ label, value, onChange, suggestions, placeholder }: {
  label: string; value: string[]; onChange: (v: string[]) => void; suggestions: readonly string[]; placeholder: string;
}) {
  const [draft, setDraft] = useState('');
  const has = (t: string) => value.some((v) => v.toLowerCase() === t.toLowerCase());
  const add = (t: string) => { onChange(cleanTags([...value, t])); setDraft(''); };
  const full = value.length >= MAX_TAGS;
  const left = suggestions.filter((s) => !has(s));

  return (
    <div>
      <p className={cn('text-xs font-medium uppercase tracking-wider mb-2', MUTED)}>{label}</p>
      <div className="flex flex-wrap gap-1.5 min-h-[30px]">
        {value.length === 0 && <span className={cn('text-sm italic py-1', MUTED)}>None added yet</span>}
        {value.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full text-xs font-medium bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-white">
            {t}
            <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((v) => v !== t))} className="p-0.5 rounded-full hover:bg-violet-200 dark:hover:bg-white/15">
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
      </div>
      {!full && left.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {left.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => add(s)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border border-dashed border-gray-300 text-gray-600 hover:border-violet-400 hover:text-violet-700 dark:border-white/15 dark:text-violet-300/70 dark:hover:border-violet-400 dark:hover:text-white transition-colors"
            >
              <Plus className="w-3 h-3" />{s}
            </button>
          ))}
        </div>
      )}
      {!full && (
        <form
          onSubmit={(e) => { e.preventDefault(); if (draft.trim()) add(draft); }}
          className="flex gap-2 mt-2.5"
        >
          <input
            value={draft}
            maxLength={MAX_TAG_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder}
            className="flex-1 min-w-0 px-3 py-1.5 text-sm bg-white border border-gray-200 rounded-lg text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-brand focus:outline-none dark:bg-white/5 dark:border-white/10 dark:text-white dark:placeholder-violet-300/40"
          />
          <button type="submit" disabled={!draft.trim()} className="px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-40 dark:border-white/10 dark:text-violet-100 dark:hover:bg-white/10">
            Add
          </button>
        </form>
      )}
    </div>
  );
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

function SkillsAndPlatforms({ user }: { user: MyProfile }) {
  const { updateProfile } = useMyProfile();
  const [markets, setMarkets] = useState<string[]>(user.marketplaces ?? []);
  const [skills,  setSkills]  = useState<string[]>(user.workSkills ?? []);

  useEffect(() => { setMarkets(user.marketplaces ?? []); setSkills(user.workSkills ?? []); }, [user.marketplaces, user.workSkills]);

  const dirty = !same(markets, user.marketplaces ?? []) || !same(skills, user.workSkills ?? []);

  return (
    <section>
      <SectionHead
        title="Skills & platforms"
        hint="What you handle, so the team knows who to ask. Pick from the list or type your own."
        right={dirty ? (
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={() => { setMarkets(user.marketplaces ?? []); setSkills(user.workSkills ?? []); }} className={cn('text-xs font-medium hover:underline', MUTED)}>
              Discard
            </button>
            <button
              type="button"
              disabled={updateProfile.isPending}
              onClick={() => updateProfile.mutate({ marketplaces: markets, workSkills: skills })}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-50"
            >
              {updateProfile.isPending && <Loader2 className="w-3 h-3 animate-spin" />}Save
            </button>
          </div>
        ) : undefined}
      />
      <div className="space-y-6">
        <TagPicker label="Marketplaces I handle" value={markets} onChange={setMarkets} suggestions={MARKETPLACES} placeholder="Another marketplace…" />
        <TagPicker label="Skills" value={skills} onChange={setSkills} suggestions={WORK_SKILLS} placeholder="Another skill…" />
      </div>
    </section>
  );
}

// ── Tab ───────────────────────────────────────────────────────────────────────

export function WorkProfileTab({ user }: { user: MyProfile }) {
  return (
    <div className="space-y-8">
      <About user={user} />
      <MyBrands brands={user.brands ?? []} />
      <WorkThisMonth user={user} />
      <SkillsAndPlatforms user={user} />
    </div>
  );
}
