'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useEffectiveRole } from '@/hooks/useAuth';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Download,
  Save,
  RefreshCw,
  Pencil,
  FileBarChart,
  Users,
  CheckCircle2,
  Clock,
  Briefcase,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Loader2,
  ArrowLeft,
  StickyNote,
  X,
  Bug,
  ListTodo,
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

export default function ReportPreviewPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const role = useEffectiveRole();
  const isAdmin = role === 'ADMIN';

  const [reportData, setReportData] = useState<ProjectReportData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);
  const [savingReport, setSavingReport] = useState<boolean>(false);
  const [regenerating, setRegenerating] = useState<boolean>(false);

  // Notes editor
  const [showNotesEditor, setShowNotesEditor] = useState<boolean>(false);
  const [notesText, setNotesText] = useState<string>('');

  // Task timeline filter & expanded rows

  useEffect(() => {
    if (status === 'loading') return;
    if (!isAdmin) {
      router.push('/dashboard');
      return;
    }

    const cachedReport = sessionStorage.getItem('current_project_report');
    if (cachedReport) {
      try {
        const parsed = JSON.parse(cachedReport);
        setReportData(parsed);
        if (parsed.adminNotes) {
          setNotesText(parsed.adminNotes);
        }
      } catch {
        toast.error('Failed to parse cached report');
      }
    } else {
      router.push('/reports/generate');
    }
    setLoading(false);
  }, [isAdmin, router, status]);

  // ── Actions ─────────────────────────────────────────────────────────────────

  const handleDownloadPDF = async () => {
    if (!reportData) return;
    setDownloadingPdf(true);
    try {
      const payload = {
        reportData: {
          ...reportData,
          adminNotes: notesText.trim() ? notesText.trim() : null,
        },
      };

      const res = await fetch('/api/admin/reports/preview-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) throw new Error('Failed to generate PDF');

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(reportData.projectName || 'Project').replace(/\s+/g, '_')}_${(reportData.monthLabel || 'Report').replace(/\s+/g, '_')}.pdf`;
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

  const handleSaveReport = async () => {
    if (!reportData) return;
    setSavingReport(true);
    try {
      const res = await fetch('/api/admin/reports/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: reportData.projectId,
          month: reportData.month,
          year: reportData.year,
          notes: notesText.trim() ? notesText.trim() : null,
          reportData: {
            ...reportData,
            adminNotes: notesText.trim() ? notesText.trim() : null,
          },
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save report');

      toast.success('Report snapshot saved to database!');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save report';
      toast.error(msg);
    } finally {
      setSavingReport(false);
    }
  };

  const handleRegenerate = async () => {
    if (!reportData) return;
    setRegenerating(true);
    try {
      const res = await fetch('/api/admin/reports/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: reportData.projectId,
          month: reportData.month,
          year: reportData.year,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to regenerate report');

      setReportData(json.data);
      sessionStorage.setItem('current_project_report', JSON.stringify(json.data));
      toast.success('Report refreshed from latest data');
    } catch {
      toast.error('Failed to regenerate report');
    } finally {
      setRegenerating(false);
    }
  };


  // ── Filtered and Sorted Tasks ───────────────────────────────────────────────

  if (loading || !reportData) {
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


  return (
    <div className="min-h-screen pb-16">
      {/* ── Sticky Top Action Bar ── */}
      <div className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-6 py-3.5 backdrop-blur shadow-xs dark:border-violet-900/30 dark:bg-surface-dark-2/95">
        {/* Left Breadcrumb */}
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-violet-300/55">
          <button
            onClick={() => router.push('/reports/generate')}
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
            onClick={handleRegenerate}
            disabled={regenerating}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-violet-200/70"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', regenerating && 'animate-spin')} />
            <span>Regenerate</span>
          </button>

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

          <button
            onClick={handleSaveReport}
            disabled={savingReport}
            className="flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-violet-700 active:scale-[0.98] transition-all"
          >
            {savingReport ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>Save Report</span>
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-6 pt-6 space-y-6">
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
                    onClick={() => {
                      setNotesText('');
                      setShowNotesEditor(false);
                    }}
                    className="px-3 py-1 text-xs text-slate-600 hover:text-slate-800 dark:text-gray-400"
                  >
                    Discard
                  </button>
                  <button
                    onClick={() => {
                      setShowNotesEditor(false);
                      toast.success('Notes updated for report');
                    }}
                    className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    Done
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
                Monthly Project Report
              </span>
              <p className="text-3xl font-extrabold text-white">{monthLabel}</p>
              <p className="text-xs text-violet-200/80 mt-1">
                Generated by {generatedBy}
              </p>
            </div>
          </div>
        </div>

        {/* ── SECTIONS 1–6: shared with the other report page ── */}
        <ReportSections reportData={reportData} />

        {/* ── SECTION 7: Admin Notes Card (if present) ── */}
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
