'use client';

import { useState } from 'react';
import { Loader2, Pencil, Check, Bug, CheckCircle, XCircle, ShieldCheck, Globe } from 'lucide-react';
import { cn, formatDate } from '@/lib/utils';
import { useVerifyBug } from '@/hooks/useTasks';
import type { Task } from '@/types';
import type { BugSeverity } from '@prisma/client';
import { SEVERITY_CONFIG, BROWSER_OPTIONS, OS_OPTIONS, DEVICE_OPTIONS } from '@/lib/bugUtils';
import type { useAuth } from '@/hooks/useAuth';

/** The bug-only part of the task panel: severity, steps, expected vs actual, environment, versions, verification. */
export function BugDetailsSection({ task, user, isAdmin, handleUpdate }: {
  task: Task;
  user: ReturnType<typeof useAuth>['user'];
  isAdmin: boolean;
  handleUpdate: (patch: Partial<Task>) => void;
}) {
  const [editingSteps,       setEditingSteps]       = useState(false);
  const [stepsDraft,         setStepsDraft]         = useState<string[]>([]);
  const [editingExpected,    setEditingExpected]    = useState(false);
  const [expectedDraft,      setExpectedDraft]      = useState('');
  const [editingActualBeh,   setEditingActualBeh]   = useState(false);
  const [actualBehDraft,     setActualBehDraft]     = useState('');
  const [editingEnv,         setEditingEnv]         = useState(false);
  const [editingAffected,    setEditingAffected]    = useState(false);
  const [affectedDraft,      setAffectedDraft]      = useState('');
  const [editingFixed,       setEditingFixed]       = useState(false);
  const [fixedDraft,         setFixedDraft]         = useState('');
  const verifyBug = useVerifyBug();

  return (
                <>
                  <div className="border-t border-gray-100 dark:border-violet-900/30" />

                  {/* Section header */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Bug className="w-4 h-4 text-red-500 shrink-0" />
                      <span className="text-sm font-semibold text-gray-900 dark:text-white">Bug Details</span>
                    </div>
                    {task.severity && (() => {
                      const cfg = SEVERITY_CONFIG[task.severity as BugSeverity];
                      return (
                        <span className={cn('flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border', cfg.bgColor, cfg.color, cfg.borderColor)}>
                          <span className={cn('w-2 h-2 rounded-full', cfg.dotColor)} />
                          {cfg.label}
                        </span>
                      );
                    })()}
                  </div>

                  {/* Severity inline edit */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">Severity</p>
                      <select
                        value={task.severity ?? ''}
                        onChange={(e) => handleUpdate({ severity: e.target.value as BugSeverity } as Partial<Task>)}
                        className="w-full text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none"
                      >
                        {(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as BugSeverity[]).map((s) => (
                          <option key={s} value={s}>{SEVERITY_CONFIG[s].icon} {SEVERITY_CONFIG[s].label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">Affected Version</p>
                      {editingAffected ? (
                        <input
                          autoFocus
                          value={affectedDraft}
                          onChange={(e) => setAffectedDraft(e.target.value)}
                          onBlur={() => { handleUpdate({ affectedVersion: affectedDraft } as Partial<Task>); setEditingAffected(false); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') { handleUpdate({ affectedVersion: affectedDraft } as Partial<Task>); setEditingAffected(false); } if (e.key === 'Escape') setEditingAffected(false); }}
                          className="w-full text-xs bg-gray-50 dark:bg-surface-dark-3 border border-brand rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none"
                        />
                      ) : (
                        <p
                          onClick={() => { setAffectedDraft(task.affectedVersion ?? ''); setEditingAffected(true); }}
                          className="text-xs text-gray-700 dark:text-violet-200/70 cursor-text hover:bg-gray-50 dark:hover:bg-surface-dark-3 rounded px-1 py-0.5 transition-colors duration-150"
                        >
                          {task.affectedVersion || <span className="italic text-gray-400 dark:text-violet-300/45">Not specified</span>}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1">Fixed In Version</p>
                      {editingFixed ? (
                        <input
                          autoFocus
                          value={fixedDraft}
                          onChange={(e) => setFixedDraft(e.target.value)}
                          onBlur={() => { handleUpdate({ fixedInVersion: fixedDraft } as Partial<Task>); setEditingFixed(false); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') { handleUpdate({ fixedInVersion: fixedDraft } as Partial<Task>); setEditingFixed(false); } if (e.key === 'Escape') setEditingFixed(false); }}
                          className="w-full text-xs bg-gray-50 dark:bg-surface-dark-3 border border-brand rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none"
                        />
                      ) : (
                        <p
                          onClick={() => { setFixedDraft(task.fixedInVersion ?? ''); setEditingFixed(true); }}
                          className="text-xs text-gray-700 dark:text-violet-200/70 cursor-text hover:bg-gray-50 dark:hover:bg-surface-dark-3 rounded px-1 py-0.5 transition-colors duration-150"
                        >
                          {task.fixedInVersion || <span className="italic text-gray-400 dark:text-violet-300/45">Not specified</span>}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Steps to Reproduce */}
                  <div>
                    <div className="flex items-center gap-1 mb-2">
                      <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider">Steps to Reproduce</p>
                      {(isAdmin || task.reporterId === user?.id) && !editingSteps && (
                        <button
                          onClick={() => { setStepsDraft([...(task.stepsToReproduce ?? [''])]); setEditingSteps(true); }}
                          className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-all duration-150 ml-auto"
                        >
                          <Pencil className="w-3 h-3 text-gray-400" />
                        </button>
                      )}
                    </div>
                    {editingSteps ? (
                      <div className="space-y-2">
                        {stepsDraft.map((step, i) => (
                          <div key={i} className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-gray-100 dark:bg-surface-dark-3 text-gray-500 text-[10px] font-semibold flex items-center justify-center shrink-0">{i + 1}</span>
                            <input
                              value={step}
                              onChange={(e) => { const next = [...stepsDraft]; next[i] = e.target.value; setStepsDraft(next); }}
                              className="flex-1 text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none"
                            />
                            {stepsDraft.length > 1 && (
                              <button type="button" onClick={() => setStepsDraft(stepsDraft.filter((_, j) => j !== i))} className="p-1 text-gray-400 hover:text-status-absent transition-colors duration-150">
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                        <button type="button" onClick={() => setStepsDraft([...stepsDraft, ''])} className="text-xs text-brand hover:text-brand-hover transition-colors duration-150">+ Add step</button>
                        <div className="flex gap-2 mt-2">
                          <button
                            onClick={() => { handleUpdate({ stepsToReproduce: stepsDraft.filter((s) => s.trim()) } as Partial<Task>); setEditingSteps(false); }}
                            className="flex items-center gap-1 px-2 py-1 text-xs font-medium bg-brand text-white rounded-md hover:bg-brand-hover transition-colors duration-150"
                          >
                            <Check className="w-3 h-3" /> Save
                          </button>
                          <button onClick={() => setEditingSteps(false)} className="px-2 py-1 text-xs text-gray-500 border border-gray-200 dark:border-violet-900/40 rounded-md hover:bg-gray-50 dark:hover:bg-surface-dark-3 transition-colors duration-150">Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <ol className="space-y-1.5">
                        {(task.stepsToReproduce ?? []).map((step, i) => (
                          <li key={i} className="flex items-start gap-2 text-sm">
                            <span className="w-5 h-5 rounded-full bg-gray-100 dark:bg-surface-dark-3 text-gray-500 dark:text-violet-300/55 text-[10px] font-semibold flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                            <span className="text-gray-700 dark:text-violet-200/70">{step}</span>
                          </li>
                        ))}
                        {!task.stepsToReproduce?.length && <p className="text-xs text-gray-400 dark:text-violet-300/45 italic">No steps recorded.</p>}
                      </ol>
                    )}
                  </div>

                  {/* Expected vs Actual Behavior */}
                  <div className="grid grid-cols-2 gap-3">
                    {/* Expected */}
                    <div className="bg-green-50 dark:bg-green-900/10 rounded-lg p-3">
                      <div className="flex items-center gap-1 mb-2">
                        <p className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider">Expected</p>
                        <CheckCircle className="w-3.5 h-3.5 text-status-present ml-auto" />
                      </div>
                      {editingExpected ? (
                        <textarea
                          autoFocus
                          value={expectedDraft}
                          onChange={(e) => setExpectedDraft(e.target.value)}
                          onBlur={() => { handleUpdate({ expectedBehavior: expectedDraft } as Partial<Task>); setEditingExpected(false); }}
                          rows={3}
                          className="w-full text-xs bg-white dark:bg-surface-dark-3 border border-green-200 dark:border-green-800 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-green-400 focus:outline-none resize-none"
                        />
                      ) : (
                        <p
                          onClick={() => { setExpectedDraft(task.expectedBehavior ?? ''); setEditingExpected(true); }}
                          className="text-sm text-gray-700 dark:text-violet-200/70 cursor-text leading-relaxed"
                        >
                          {task.expectedBehavior || <span className="italic text-gray-400 dark:text-violet-300/45 text-xs">Not specified</span>}
                        </p>
                      )}
                    </div>
                    {/* Actual */}
                    <div className="bg-red-50 dark:bg-red-900/10 rounded-lg p-3">
                      <div className="flex items-center gap-1 mb-2">
                        <p className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider">Actual</p>
                        <XCircle className="w-3.5 h-3.5 text-status-absent ml-auto" />
                      </div>
                      {editingActualBeh ? (
                        <textarea
                          autoFocus
                          value={actualBehDraft}
                          onChange={(e) => setActualBehDraft(e.target.value)}
                          onBlur={() => { handleUpdate({ actualBehavior: actualBehDraft } as Partial<Task>); setEditingActualBeh(false); }}
                          rows={3}
                          className="w-full text-xs bg-white dark:bg-surface-dark-3 border border-red-200 dark:border-red-800 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-red-400 focus:outline-none resize-none"
                        />
                      ) : (
                        <p
                          onClick={() => { setActualBehDraft(task.actualBehavior ?? ''); setEditingActualBeh(true); }}
                          className="text-sm text-gray-700 dark:text-violet-200/70 cursor-text leading-relaxed"
                        >
                          {task.actualBehavior || <span className="italic text-gray-400 dark:text-violet-300/45 text-xs">Not specified</span>}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Environment */}
                  <div>
                    <div className="flex items-center gap-1 mb-2">
                      <Globe className="w-3.5 h-3.5 text-gray-400" />
                      <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider">Environment</p>
                      {!editingEnv && (
                        <button onClick={() => setEditingEnv(true)} className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-all duration-150 ml-auto">
                          <Pencil className="w-3 h-3 text-gray-400" />
                        </button>
                      )}
                    </div>
                    {editingEnv ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          {(['browser', 'os', 'device', 'appVersion'] as const).map((key) => (
                            <div key={key}>
                              <p className="text-[10px] text-gray-400 uppercase mb-0.5">{key === 'appVersion' ? 'App Version' : key.charAt(0).toUpperCase() + key.slice(1)}</p>
                              {key === 'browser' || key === 'os' || key === 'device' ? (
                                <select
                                  defaultValue={(task.environment as Record<string, string> | null)?.[key] ?? ''}
                                  onChange={(e) => handleUpdate({ environment: { ...(task.environment as Record<string, string> ?? {}), [key]: e.target.value } } as Partial<Task>)}
                                  className="w-full text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none"
                                >
                                  <option value="">—</option>
                                  {(key === 'browser' ? BROWSER_OPTIONS : key === 'os' ? OS_OPTIONS : DEVICE_OPTIONS).map((o) => <option key={o} value={o}>{o}</option>)}
                                </select>
                              ) : (
                                <input
                                  defaultValue={(task.environment as Record<string, string> | null)?.[key] ?? ''}
                                  onBlur={(e) => handleUpdate({ environment: { ...(task.environment as Record<string, string> ?? {}), [key]: e.target.value } } as Partial<Task>)}
                                  placeholder="e.g. v1.2.3"
                                  className="w-full text-xs bg-gray-50 dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-md px-2 py-1.5 text-gray-700 dark:text-violet-200/70 focus:ring-2 focus:ring-brand focus:outline-none"
                                />
                              )}
                            </div>
                          ))}
                        </div>
                        <button onClick={() => setEditingEnv(false)} className="text-xs text-brand hover:text-brand-hover transition-colors duration-150">Done</button>
                      </div>
                    ) : (() => {
                      const env = task.environment as Record<string, string> | null;
                      const parts = [env?.browser, env?.os, env?.device, env?.appVersion].filter(Boolean);
                      return parts.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {parts.map((p, i) => (
                            <span key={i} className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-surface-dark-3 text-gray-600 dark:text-violet-200/70">{p}</span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-gray-400 dark:text-violet-300/45 italic">No environment specified</p>
                      );
                    })()}
                  </div>

                  {/* QA Verification (only when CLOSED) */}
                  {task.status === 'CLOSED' && (
                    <div>
                      {task.isBugVerified ? (
                        <div className="flex items-center gap-2 p-3 bg-green-50 dark:bg-green-900/10 border border-green-200 dark:border-green-800 rounded-lg">
                          <ShieldCheck className="w-4 h-4 text-status-present shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-green-700 dark:text-green-400">Bug Verified ✓</p>
                            {task.verifiedBy && task.verifiedAt && (
                              <p className="text-xs text-green-600 dark:text-green-500">
                                Verified by {task.verifiedBy.name} on {formatDate(task.verifiedAt)}
                              </p>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="p-3 bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 rounded-lg space-y-2">
                          <p className="text-xs font-medium text-amber-700 dark:text-amber-400">QA Verification Required</p>
                          <p className="text-xs text-amber-600 dark:text-amber-500">
                            This bug has been marked as fixed. Please verify the fix works correctly.
                          </p>
                          <button
                            onClick={() => verifyBug.mutate(task.id)}
                            disabled={verifyBug.isPending}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-status-present hover:bg-green-700 text-white rounded-lg transition-colors duration-150 active:scale-[0.98] disabled:opacity-60"
                          >
                            {verifyBug.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                            {verifyBug.isPending ? 'Verifying...' : 'Mark as Verified ✓'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </>
              
  );
}
