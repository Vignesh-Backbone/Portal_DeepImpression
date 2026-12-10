'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useEffectiveRole } from '@/hooks/useAuth';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Download,
  Share2,
  RefreshCw,
  Pencil,
  FileBarChart,
  Users,
  CheckCircle2,
  Clock,
  Briefcase,
  ChevronDown,
  ChevronUp,
  Loader2,
  ArrowLeft,
  StickyNote,
  X,
  Bug,
  ListTodo,
  Link as LinkIcon,
  Copy,
  ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import type { ProjectReportData, ReportTask, ReportMember } from '@/types/report';
import { cn } from '@/lib/utils';
import { ReportSections } from '@/components/reports/ReportSections';

function formatEffort(mins: number | null | undefined): string {
  if (mins === null || mins === undefined || mins === 0) return '0h 0m';
  const isNeg = mins < 0;
  const abs = Math.abs(mins);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const sign = isNeg ? '-' : '';
  if (h === 0) return `${sign}${m}m`;
  if (m === 0) return `${sign}${h}h`;
  return `${sign}${h}h ${m}m`;
}

type TimelineTab = 'ALL' | 'COMPLETED' | 'IN_PROGRESS' | 'TASKS' | 'BUGS';

interface SavedReportResponse {
  id: string;
  projectId: string;
  month: number;
  year: number;
  title: string;
  status: 'DRAFT' | 'SAVED' | 'SHARED' | 'ARCHIVED';
  shareToken?: string | null;
  shareExpiresAt?: string | null;
  isPublic: boolean;
  notes?: string | null;
  createdAt: string;
  generatedAt: string;
  reportData: ProjectReportData;
  project: {
    id: string;
    name: string;
    prefix?: string;
  };
  generatedBy: {
    id: string;
    name: string;
    avatarUrl: string | null;
  };
}

export default function SavedReportViewPage() {
  const router = useRouter();
  const params = useParams();
  const reportId = params.id as string;

  const { data: session, status: authStatus } = useSession();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const role = useEffectiveRole();
  const isAdmin = role === 'ADMIN';

  const [report, setReport] = useState<SavedReportResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);
  const [sharing, setSharing] = useState<boolean>(false);
  const [revoking, setRevoking] = useState<boolean>(false);
  const [savingNotes, setSavingNotes] = useState<boolean>(false);

  // Notes editor
  const [showNotesEditor, setShowNotesEditor] = useState<boolean>(false);
  const [notesText, setNotesText] = useState<string>('');


  const fetchReport = async () => {
    try {
      const res = await fetch(`/api/admin/reports/${reportId}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load report');
      setReport(json.data);
      if (json.data.notes) {
        setNotesText(json.data.notes);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error loading report';
      toast.error(msg);
      router.push('/reports');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (authStatus === 'loading') return;
    fetchReport();
  }, [reportId, authStatus]);

  // ── Actions ─────────────────────────────────────────────────────────────────

  const handleDownloadPDF = async () => {
    if (!report) return;
    setDownloadingPdf(true);
    try {
      const res = await fetch(`/api/admin/reports/${report.id}/download`);
      if (!res.ok) throw new Error('Failed to generate PDF');

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${report.title.replace(/\s+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success('PDF downloaded successfully');
    } catch {
      toast.error('Failed to download PDF');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleShareReport = async () => {
    if (!report) return;
    setSharing(true);
    try {
      const res = await fetch(`/api/admin/reports/${report.id}/share`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to generate share link');

      navigator.clipboard.writeText(json.data.shareUrl);
      toast.success('Public link created and copied to clipboard!');
      fetchReport();
    } catch {
      toast.error('Failed to share report');
    } finally {
      setSharing(false);
    }
  };

  const handleRevokeShare = async () => {
    if (!report) return;
    if (!confirm('Are you sure you want to revoke the public share link?')) return;

    setRevoking(true);
    try {
      const res = await fetch(`/api/admin/reports/${report.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isPublic: false,
          shareToken: null,
          shareExpiresAt: null,
          status: 'SAVED',
        }),
      });

      if (!res.ok) throw new Error('Failed to revoke share link');
      toast.success('Share link revoked successfully');
      fetchReport();
    } catch {
      toast.error('Failed to revoke share link');
    } finally {
      setRevoking(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!report) return;
    setSavingNotes(true);
    try {
      const res = await fetch(`/api/admin/reports/${report.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: notesText.trim() ? notesText.trim() : null,
        }),
      });

      if (!res.ok) throw new Error('Failed to update notes');
      toast.success('Notes updated successfully');
      setShowNotesEditor(false);
      fetchReport();
    } catch {
      toast.error('Failed to update notes');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleRefreshData = () => {
    if (!report) return;
    router.push('/reports/generate');
  };


  const reportData = report?.reportData;


  if (loading || !report || !reportData) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-violet-600" />
      </div>
    );
  }

  const {
    projectName,
    projectDescription,
    monthLabel,
    generatedBy,
    companyName,
    companyLogo,
    totalTasks,
    totalBugs,
    totalItems,
    completedItems,
    completionRate,
    workingDaysInMonth,
    members,
    stageBreakdown,
    bugSummary,
    effortSummary,
  } = reportData;


  const shareUrl = report.shareToken
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/reports/shared/${report.shareToken}`
    : '';

  return (
    <div className="min-h-screen pb-16">
      {/* ── Top Action Bar ── */}
      <div className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-6 py-3.5 backdrop-blur shadow-xs dark:border-violet-900/30 dark:bg-surface-dark-2/95">
        {/* Left Breadcrumb */}
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-violet-300/55">
          <button
            onClick={() => router.push('/reports')}
            className="flex items-center gap-1 font-medium hover:text-violet-600 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Reports</span>
          </button>
          <span>/</span>
          <span className="font-semibold text-slate-800 dark:text-gray-100/80">
            {projectName}
          </span>
          <span>/</span>
          <span className="rounded-md bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
            {monthLabel}
          </span>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2.5">
          {isAdmin && (
            <>
              <button
                onClick={() => setShowNotesEditor((prev) => !prev)}
                className={cn(
                  'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                  showNotesEditor || notesText
                    ? 'bg-amber-100 text-amber-900 hover:bg-amber-200 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-surface-dark-3 dark:text-violet-200/70'
                )}
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>{notesText ? 'Edit Notes' : 'Add Notes'}</span>
              </button>

              <button
                onClick={handleRefreshData}
                title={`Saved on ${format(new Date(report.generatedAt), 'dd MMM yyyy')}. Click to re-generate.`}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-violet-200/70"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh Data</span>
              </button>
            </>
          )}

          <button
            onClick={handleDownloadPDF}
            disabled={downloadingPdf}
            className="flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50/60 px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-900 dark:bg-violet-950/50 dark:text-violet-300"
          >
            {downloadingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>Download PDF</span>
          </button>

          {isAdmin && (
            <>
              {!report.isPublic ? (
                <button
                  onClick={handleShareReport}
                  disabled={sharing}
                  className="flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-violet-700 active:scale-[0.98] transition-all"
                >
                  {sharing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Share2 className="h-3.5 w-3.5" />
                  )}
                  <span>Share Report</span>
                </button>
              ) : (
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(shareUrl);
                    toast.success('Share link copied!');
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 active:scale-[0.98] transition-all"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Share Link</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-6 pt-6 space-y-6">
        {/* ── Share Status Banner (Admin only) ── */}
        {isAdmin && report.isPublic && report.shareToken && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 dark:border-blue-900/50 dark:bg-blue-950/20">
            <div className="flex items-center gap-2">
              <LinkIcon className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <div>
                <p className="text-xs font-semibold text-blue-950 dark:text-blue-200">
                  This report is publicly shared via link
                </p>
                {report.shareExpiresAt && (
                  <p className="text-[11px] text-blue-700/80 dark:text-blue-300/70">
                    Link expires on {format(new Date(report.shareExpiresAt), 'dd MMMM yyyy')}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="w-64 rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs text-slate-700 select-all dark:border-blue-800 dark:bg-surface-dark-2 dark:text-violet-200/70"
              />
              <button
                onClick={() => {
                  navigator.clipboard.writeText(shareUrl);
                  toast.success('Share link copied to clipboard!');
                }}
                className="rounded-md bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Copy
              </button>
              <button
                onClick={handleRevokeShare}
                disabled={revoking}
                className="rounded-md bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-400"
              >
                Revoke
              </button>
            </div>
          </div>
        )}

        {/* ── Inline Sliding Notes Editor ── */}
        <AnimatePresence>
          {showNotesEditor && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.25 }}
              className="overflow-hidden rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/20"
            >
              <div className="flex items-center justify-between pb-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-300">
                  <StickyNote className="h-4 w-4 text-amber-600" />
                  <span>Report Notes & Observations</span>
                </div>
                <button
                  onClick={() => setShowNotesEditor(false)}
                  className="rounded p-1 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <textarea
                value={notesText}
                onChange={(e) => setNotesText(e.target.value.slice(0, 2000))}
                rows={3}
                placeholder="Add any notes, summary remarks, or context for this monthly report..."
                className="w-full rounded-lg border border-amber-200 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 dark:border-amber-800 dark:bg-surface-dark-2 dark:text-white"
              />

              <div className="mt-2 flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  {notesText.length}/2000 characters
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowNotesEditor(false)}
                    className="px-3 py-1 text-xs text-slate-600 hover:text-slate-800 dark:text-gray-400"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveNotes}
                    disabled={savingNotes}
                    className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    {savingNotes ? 'Saving...' : 'Save Notes'}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── SECTION 0: Report Header Card ── */}
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-violet-600 via-violet-700 to-violet-800 p-8 text-white shadow-md">
          <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              {companyLogo ? (
                <img
                  src={companyLogo}
                  alt="Company Logo"
                  className="h-12 w-12 rounded-xl bg-white/10 p-1 backdrop-blur object-contain border border-white/20"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/20 font-bold text-white border border-white/20">
                  <FileBarChart className="h-6 w-6" />
                </div>
              )}
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-violet-200">
                  {companyName}
                </p>
                <h1 className="text-2xl font-black text-white">{projectName}</h1>
                {projectDescription ? (
                  <p className="mt-1 text-sm text-violet-100/80 max-w-xl">
                    {projectDescription}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="text-left md:text-right">
              <span className="text-xs uppercase tracking-widest text-violet-200 font-semibold">
                Monthly Project Report (Saved Snapshot)
              </span>
              <p className="text-3xl font-extrabold text-white">{monthLabel}</p>
              <p className="text-xs text-violet-200/80 mt-1">
                Generated by {generatedBy} · Saved {format(new Date(report.generatedAt), 'dd MMM yyyy')}
              </p>
            </div>
          </div>
        </div>

        {/* ── SECTIONS 1–6: shared with the other report page ── */}
        <ReportSections reportData={reportData} />

        {/* ── SECTION 7: Admin Notes Card ── */}
        {notesText ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-6 shadow-xs dark:border-amber-900/40 dark:bg-amber-950/20">
            <h2 className="text-base font-bold text-amber-900 dark:text-amber-300 mb-2 flex items-center gap-2">
              <StickyNote className="h-4 w-4 text-amber-600" />
              <span>Notes & Observations</span>
            </h2>
            <p className="text-sm text-slate-800 dark:text-gray-100/80 whitespace-pre-wrap leading-relaxed">
              {notesText}
            </p>
            <p className="mt-4 text-xs font-semibold text-slate-500">
              — {generatedBy}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
